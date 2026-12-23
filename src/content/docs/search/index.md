---
title: Search
description: Find section numbers, drawings, signs, and wording in the standards.
tableOfContents: false
pagefind: false
---

<form id="standards-search" class="standards-search" role="search">
<label class="search-query" for="standards-query">Code, topic, or exact wording
<input list="query-guesses" id="standards-query" name="q" type="search" placeholder="E 664.12, MPP 531 S-418.6 sheet 8, or curb ramp" autocomplete="off" />
</label>
<label class="search-facet" for="standards-source">Source
<select id="standards-source" name="source">
<option value="">All sources</option><option>CA MUTCD</option><option>WA MUTCD</option><option>OR MUTCD</option><option>Federal MUTCD</option><option>Caltrans</option><option>LADOT</option><option>LA BOE</option><option>Local cities</option><option>Regional standards</option><option>Transit operators</option><option>Signs</option><option>Markings</option><option>Topics and tools</option><option>Guides and references</option>
</select></label>
<label class="search-facet" for="issuer-filter">Issuer<select id="issuer-filter" name="issuer"><option value="">All issuers</option></select></label>
<label class="search-facet" for="match-style">Match<select id="match-style" name="match"><option value="all">Titles and full text</option><option value="titles">Codes and titles</option><option value="exact">Exact identifier</option></select></label><datalist id="query-guesses"></datalist>
<div class="search-actions"><button type="submit">Search</button><button id="standards-clear" type="button">Clear search &amp; filters</button></div>
</form>
<p id="standards-status" role="status" aria-live="polite"></p>
<ol id="standards-results" aria-label="Search results"></ol>
<button id="standards-more" type="button" hidden>Show more results</button>
<noscript>Search needs JavaScript. Browse the <a href="/keywords/">keyword index</a> or the <a href="/sources/">source directory</a>.</noscript>

<style>
  #standards-search { display:flex; flex-wrap:wrap; gap:.8rem; align-items:end; }
  #standards-search label { display:grid; gap:.3rem; min-width:0; }
  #standards-search .search-query { flex:1 1 100%; }
  #standards-search .search-facet { flex:1 1 12rem; }
  #standards-search :is(input,select) { width:100%; box-sizing:border-box; }
  #standards-search .search-actions { display:flex; flex-wrap:wrap; gap:.5rem; flex-basis:100%; }
</style>
