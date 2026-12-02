(function(){
  function run(){
    var box=document.querySelector('[data-lisp-filter]');if(!box)return;
    var count=document.querySelector('[data-lisp-count]');
    var suites=[].slice.call(document.querySelectorAll('details.lisp-suite'));
    var total=document.querySelectorAll('[data-lisp-row]').length;
    function apply(){
      var q=box.value.trim().toLowerCase(),shown=0;
      suites.forEach(function(d){
        var rows=[].slice.call(d.querySelectorAll('[data-lisp-row]')),hit=0;
        var suiteMatch=q&&d.querySelector('summary').textContent.toLowerCase().indexOf(q)>-1;
        rows.forEach(function(r){var ok=!q||suiteMatch||r.textContent.toLowerCase().indexOf(q)>-1;r.classList.toggle('lisp-hidden',!ok);if(ok)hit++;});
        [].slice.call(d.querySelectorAll('tr.lisp-group')).forEach(function(g){
          var n=g.nextElementSibling,any=false;
          while(n&&!n.classList.contains('lisp-group')){if(!n.classList.contains('lisp-hidden'))any=true;n=n.nextElementSibling;}
          g.classList.toggle('lisp-hidden',!any);
        });
        d.classList.toggle('lisp-hidden',q&&!hit);
        if(q)d.open=hit>0;
        shown+=hit;
      });
      count.textContent=q?shown+' of '+total+' commands':total+' commands';
    }
    var q0=new URLSearchParams(location.search).get('q');if(q0)box.value=q0;
    box.addEventListener('input',apply);
    function go(){
      if(!location.hash)return;
      var t=document.getElementById(decodeURIComponent(location.hash.slice(1)));if(!t)return;
      var d=t.tagName==='DETAILS'?t:t.closest('details');
      if(d){d.classList.remove('lisp-hidden');d.open=true;}
      if(t.tagName==='TR'){
        if(box.value){box.value='';apply();if(d)d.open=true;}
        [].slice.call(document.querySelectorAll('.lisp-target')).forEach(function(r){r.classList.remove('lisp-target');});
        t.classList.add('lisp-target');
        setTimeout(function(){t.scrollIntoView({block:'center'});},30);
      }
    }
    window.addEventListener('hashchange',go);
    apply();
    go();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);else run();
})();
