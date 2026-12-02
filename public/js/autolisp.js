(function(){
  function run(){
    var box=document.querySelector('[data-lisp-filter]');if(!box)return;
    var count=document.querySelector('[data-lisp-count]');
    var secs=[].slice.call(document.querySelectorAll('details.lisp-sec'));
    var total=document.querySelectorAll('[data-lisp-row]').length;
    function apply(){
      var q=box.value.trim().toLowerCase(),shown=0;
      secs.forEach(function(d){
        var cards=[].slice.call(d.querySelectorAll('[data-lisp-row]')),hit=0;
        var secMatch=q&&d.querySelector('summary').textContent.toLowerCase().indexOf(q)>-1;
        cards.forEach(function(c){var ok=!q||secMatch||c.textContent.toLowerCase().indexOf(q)>-1;c.classList.toggle('lisp-hidden',!ok);if(ok)hit++;});
        d.classList.toggle('lisp-hidden',!!q&&!hit);
        if(q)d.open=hit>0;
        shown+=hit;
      });
      count.textContent=q?shown+' of '+total+' commands':total+' commands';
    }
    var q0=new URLSearchParams(location.search).get('q');if(q0)box.value=q0;
    box.addEventListener('input',apply);
    document.addEventListener('click',function(e){
      var b=e.target.closest('.lisp-pic');if(!b)return;
      var card=b.closest('.lisp-card');var big=!card.classList.contains('lisp-big');
      card.classList.toggle('lisp-big',big);
      b.setAttribute('aria-label',(big?'Shrink':'Enlarge')+' the '+card.id.slice(4).toUpperCase()+' illustration');
      if(big)setTimeout(function(){card.scrollIntoView({block:'nearest',behavior:'smooth'});},30);
    });
    function go(){
      if(!location.hash)return;
      var t=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(!t)return;
      var d=t.tagName==='DETAILS'?t:t.closest('details');
      if(t.hasAttribute('data-lisp-row')&&box.value){box.value='';apply();}
      if(d){d.classList.remove('lisp-hidden');d.open=true;}
      if(t.hasAttribute('data-lisp-row')){
        [].slice.call(document.querySelectorAll('.lisp-target')).forEach(function(r){r.classList.remove('lisp-target');});
        t.classList.add('lisp-target');
      }
      setTimeout(function(){t.scrollIntoView({block:t.tagName==='DETAILS'?'start':'center'});},30);
    }
    window.addEventListener('hashchange',go);
    apply();
    go();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);else run();
})();
