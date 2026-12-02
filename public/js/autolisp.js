(function(){
  function run(){
    var box=document.querySelector('[data-lisp-filter]');if(!box)return;
    var count=document.querySelector('[data-lisp-count]');
    var list=function(nodes){return [].slice.call(nodes);};
    var clean=function(text){return text.toLowerCase().replace(/\s+/g,' ').trim();};
    var secs=list(document.querySelectorAll('details.lisp-sec'));
    var disclosures=list(document.querySelectorAll('details.lisp-sec,details.lisp-alternates,details.lisp-settings'));
    var openBeforeSearch=null;
    function ownText(card){
      var copy=card.cloneNode(true);
      list(copy.querySelectorAll('.lisp-alternates')).forEach(function(d){d.remove();});
      return clean(copy.textContent);
    }
    var groups=secs.map(function(section){
      var tasks=list(section.querySelectorAll('[data-lisp-row]')).filter(function(card){return card.getAttribute('data-lisp-role')!=='mode';});
      return {section:section,text:clean(section.querySelector('summary').textContent),tasks:tasks.map(function(card){
        return {card:card,text:ownText(card),alternate:card.querySelector('.lisp-alternates'),
          modes:list(card.querySelectorAll('[data-lisp-role="mode"]')).map(function(mode){return {card:mode,text:ownText(mode)};})};
      })};
    });
    var totalTasks=groups.reduce(function(n,g){return n+g.tasks.length;},0);
    var totalModes=groups.reduce(function(n,g){return n+g.tasks.reduce(function(v,t){return v+t.modes.length;},0);},0);
    function apply(){
      var q=clean(box.value),words=q.split(' ').filter(Boolean),shownTasks=0,shownModes=0;
      var matches=function(text){return words.every(function(word){return text.indexOf(word)>-1;});};
      if(q&&!openBeforeSearch)openBeforeSearch=disclosures.map(function(d){return d.open;});
      groups.forEach(function(group){
        var hit=0,secMatch=!!q&&matches(group.text);
        group.tasks.forEach(function(task){
          var mainMatch=!q||secMatch||matches(task.text),modeHit=false,visibleModes=0;
          task.modes.forEach(function(mode){
            var match=!q||secMatch||matches(mode.text),show=mainMatch||match;
            mode.card.classList.toggle('lisp-hidden',!show);
            if(show)visibleModes++;
            if(match)modeHit=true;
          });
          var show=mainMatch||modeHit;
          task.card.classList.toggle('lisp-hidden',!show);
          if(show){hit++;shownTasks++;shownModes+=visibleModes;}
          if(task.alternate){
            task.alternate.classList.toggle('lisp-hidden',!visibleModes);
            if(q)task.alternate.open=modeHit;
          }
          if(q)list(task.card.querySelectorAll('.lisp-settings')).forEach(function(d){d.open=matches(clean(d.textContent));});
        });
        group.section.classList.toggle('lisp-hidden',!!q&&!hit);
        if(q)group.section.open=hit>0;
      });
      if(!q&&openBeforeSearch){disclosures.forEach(function(d,i){d.open=openBeforeSearch[i];});openBeforeSearch=null;}
      if(count)count.textContent=q?shownTasks+' of '+totalTasks+' main tasks · '+shownModes+' of '+totalModes+' alternate modes':totalTasks+' main tasks · '+totalModes+' alternate modes';
    }
    var q0=new URLSearchParams(location.search).get('q');if(q0)box.value=q0;
    box.addEventListener('input',apply);
    document.addEventListener('click',function(e){
      var b=e.target.closest('.lisp-pic');if(!b)return;
      var card=b.closest('.lisp-card');var big=!card.classList.contains('lisp-big');
      card.classList.toggle('lisp-big',big);
      b.setAttribute('aria-expanded',String(big));
      b.setAttribute('aria-label',(big?'Shrink':'Enlarge')+' the '+card.id.slice(4).toUpperCase()+' illustration');
      if(big)setTimeout(function(){card.scrollIntoView({block:'nearest',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});},30);
    });
    function go(){
      if(!location.hash)return;
      var id;try{id=decodeURIComponent(location.hash.slice(1));}catch{return;}
      var t=document.getElementById(id);if(!t)return;
      var row=t.closest('[data-lisp-row]');
      if(row&&box.value){box.value='';apply();}
      var d=t.tagName==='DETAILS'?t:t.closest('details');
      while(d){d.classList.remove('lisp-hidden');d.open=true;d=d.parentElement&&d.parentElement.closest('details');}
      if(row){
        list(document.querySelectorAll('.lisp-target')).forEach(function(r){r.classList.remove('lisp-target');});
        row.classList.add('lisp-target');
      }
      setTimeout(function(){t.scrollIntoView({block:t.tagName==='DETAILS'?'start':'center'});},30);
    }
    window.addEventListener('hashchange',go);
    apply();
    go();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);else run();
})();
