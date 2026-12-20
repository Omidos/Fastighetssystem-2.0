/**
 * Fastighetshjälpens virtuella simulator: syntetisk värld (påhittade data) för
 * träning och utvärdering. Allt i RAM, inga filer skrivs.
 * Kör: npm run ai:sim
 */
import { Fastighetshjälpen, simulateCases, evaluateEngine } from '../src/utils/aiMotor.ts';
import { simulateWorld, evaluateWorld } from '../src/utils/aiCore.ts';

const engine = new Fastighetshjälpen(simulateCases(400, 1));
const cases = evaluateEngine(engine, simulateCases(300, 999));
const world = evaluateWorld(simulateWorld(7));
console.log('Fastighetshjälpen — virtuell utvärdering (syntetiska data, endast RAM)');
console.log(`Ärenden: kategori ${(cases.categoryAccuracy * 100).toFixed(1)}%, prioritet ${(cases.priorityAccuracy * 100).toFixed(1)}%, inom ±1 ${(cases.priorityWithinOne * 100).toFixed(1)}% (n=${cases.total})`);
console.log(`Dokument: typ ${(world.kindAccuracy * 100).toFixed(1)}%, sortering ${(world.filingAccuracy * 100).toFixed(1)}%, dubbletter ${world.duplicatesFound}, ostödda ${world.unsupportedFound}`);
console.log(`Ekonomi: ${world.anomaliesFound} avvikelser hittade. Insikter: ${world.insights}.`);
if (cases.confusion.length) console.log('Vanligaste förväxlingar:', cases.confusion);
