import { normalizeSwedishText, type DocumentCategory } from './documentMatcher.ts';

export interface ApprovedDocumentLink {
  relativePath: string; folder: string; entityId: string; fileName: string;
}

export const documentParent = (p: string) => p.replace(/\\/g, '/').split('/').slice(0,-1).join('/');

/** Reuse unambiguous directory conventions inferred from already approved links.
 * An inferred rule is only a suggestion; the user still approves the batch. */
export function inferApprovedFolderRule(path: string, links: ApprovedDocumentLink[]) {
  const dir = documentParent(path);
  const family = links.filter(r => documentParent(r.relativePath) === dir && r.relativePath !== path);
  return dir ? folderRule(family) : null;
}

// Only for new paths. Existing links must never be treated as evidence for themselves.
export function indexNewFileRules(links: Iterable<ApprovedDocumentLink>) {
  const folders = new Map<string, ApprovedDocumentLink[]>();
  for (const link of links) {
    const dir = documentParent(link.relativePath);
    if (!dir) continue;
    const family = folders.get(dir);
    if (family) family.push(link);
    else folders.set(dir, [link]);
  }
  const rules = new Map<string, NonNullable<ReturnType<typeof folderRule>>>();
  for (const [dir, family] of folders) {
    const rule = folderRule(family);
    if (rule) rules.set(dir, rule);
  }
  return rules;
}

function folderRule(family: ApprovedDocumentLink[]) {
  if (!family.length) return null;
  const propertyIds = new Set(family.map(r => r.entityId));
  const categories = new Set(family.map(r => r.folder));
  if (propertyIds.size !== 1) return null;
  return {propertyId: family[0].entityId, category: family.length >= 2 && categories.size === 1 ? family[0].folder as DocumentCategory : undefined, evidence: family.slice(0, 5).map(r => r.fileName), count: family.length};
}

export interface DocumentMetadataProposal {
  name: string; type: string; property?: string; owner?: string;
  occupancies: string[]; projects: string[]; suppliers: string[];
  dates: string[]; summary: string; evidence: string;
}

export function proposeDocumentMetadata(input: {
  fileName: string; extractedText: string; property?: string; owner?: string;
  occupancies?: string[]; projects?: string[]; suppliers?: string[]; category: string;
}): DocumentMetadataProposal {
  const text = input.extractedText.replace(/\s+/g,' ').trim();
  const normalized = normalizeSwedishText(input.fileName + ' ' + text);
  const named = (names: string[] = []) => names.filter(n => n.trim().length >= 4 && normalized.includes(normalizeSwedishText(n))).slice(0,5);
  const type = /\bserviceavtal\b/.test(normalized) ? 'Serviceavtal'
    : /\bhyresavtal\b/.test(normalized) ? 'Hyresavtal'
    : /\bbesiktningsprotokoll\b/.test(normalized) ? 'Besiktningsprotokoll'
    : /\b(sba|brandskydd)\b/.test(normalized) ? 'Brandskydd / SBA'
    : input.category;
  const dates = [...new Set(text.match(/\b(?:19|20)\d{2}[-./](?:0[1-9]|1[0-2])[-./](?:0[1-9]|[12]\d|3[01])\b/g) || [])].slice(0,10);
  return {name: input.fileName.replace(/\.[^.]+$/, '').replace(/_/g,' '), type, property: input.property, owner: input.owner,
    occupancies: named(input.occupancies), projects: named(input.projects), suppliers: named(input.suppliers), dates,
    summary: text.slice(0,320), evidence: 'Förslag från filnamn, textutdrag och befintliga register. Datumens innebörd behöver granskas.'};
}

/** Project and technical context are independent of document type. */
export function proposeDocumentContext(input: {relativePath:string; fileName:string; extractedText?:string; propertyId:string; projects:Array<{id:string;name:string;projectNumber?:string;propertyId:string}>}) {
  const path = normalizeSwedishText(input.relativePath+' '+input.fileName);
  const content = normalizeSwedishText(input.extractedText || '');
  const contains = (part:string, text:string) => part.length>=4 && (' '+text+' ').includes(' '+part+' ');
  const candidates = input.projects.filter(p=>p.propertyId===input.propertyId).filter(p=>
    [p.name,p.projectNumber||''].some(value=>[path,content].some(t=>contains(normalizeSwedishText(value),t))));
  const combined = path+' '+content;
  const technicalArea = /passage|passersystem|passagesystem|inbrottslarm|kortlasare|arx/.test(combined) ? 'Passage & Larm'
    : /brand|\bsba\b/.test(combined) ? 'Brandskydd / SBA'
    : /ventilation|\bovk\b/.test(combined) ? 'Ventilation'
    : /\bhiss/.test(combined) ? 'Hiss' : '';
  return {projectId:candidates.length===1 ? candidates[0].id : '', projectReason:candidates.length===1 ? 'Projektets namn eller nummer i sökväg/text' : candidates.length>1 ? 'Flera möjliga projekt – välj själv' : '', technicalArea};
}
