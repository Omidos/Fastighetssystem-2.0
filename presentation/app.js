const modules = {
 overview:['Börja med överblicken','Mina ärenden, projekt, uppgifter och nyheter på en anpassningsbar startsida.','Översikt'],
 properties:['Samla lokaler och verksamheter','Sök, filtrera och följ lokalbeståndet, ytor och verksamheter.','Lokaler'],
 cases:['Följ varje ärende','Håll ordning på felanmälningar, ansvar, status, prioritet och uppföljning.','Ärenden'],
 projects:['Från idé till genomförande','Följ projekt, tidplaner, status och aktiviteter.','Projekt'],
 planning:['Planera lokalbehov','Överblicka bestånd, samnyttjande, nyckeltal och kostnadsprognoser.','Lokalbehovsplan'],
 finance:['Samordna ekonomi och beställningar','Arbeta med beställningslistor, budget, utfall och investeringar.','Ekonomi och årshjul'],
 reuse:['Ge inventarier ett nytt liv','Se tillgängliga inventarier och vad som kan reserveras eller flyttas.','Återbruk'],
 maintenance:['Planera kommande underhåll','Följ komponenter och åtgärder i underhållsplanen.','Underhållsplan'],
};
const buttons=[...document.querySelectorAll('[data-module]')];
const panel=document.querySelector('#module-panel');
const image=document.querySelector('#module-image');
function select(button,focus=false){
 const key=button.dataset.module;
 const [heading,description,name]=modules[key];
 buttons.forEach(b=>{b.setAttribute('aria-selected',String(b===button));b.tabIndex=b===button?0:-1;});
 panel.setAttribute('aria-labelledby',button.id);
 document.querySelector('#module-heading').textContent=heading;
 document.querySelector('#module-description').textContent=description;
 image.src='assets/'+key+'.webp';image.alt=name+' från Fastighetssystemets publika demo';
 document.querySelector('#module-image-link').href=image.getAttribute('src');
 if(focus)button.focus();
}
buttons.forEach((button,index)=>{
 button.tabIndex=index===0?0:-1;
 button.addEventListener('click',()=>select(button));
 button.addEventListener('keydown',event=>{
  const directions=['ArrowDown','ArrowRight','ArrowUp','ArrowLeft','Home','End'];
  if(!directions.includes(event.key))return;
  event.preventDefault();
  const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(['ArrowDown','ArrowRight'].includes(event.key)?1:buttons.length-1))%buttons.length;
  select(buttons[next],true);
 });
});
