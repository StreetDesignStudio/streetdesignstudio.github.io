/* Bound network stalls without changing PMTiles byte ranges, ETags or decoding. */
const aborted = signal => signal?.reason || new DOMException('Map request canceled', 'AbortError');
const retryable = error => error?.name === 'TimeoutError' || error instanceof TypeError ||
  /^(?:Bad response code: (?:408|429|5\d\d)|Failed to fetch|NetworkError|Load failed)/.test(error?.message || '');

function pause(ms, signal) {
  if (!ms) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const finish = () => { signal?.removeEventListener('abort', cancel); resolve(); };
    const cancel = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancel); reject(aborted(signal)); };
    const timer = setTimeout(finish, ms);
    if (signal?.aborted) cancel(); else signal?.addEventListener('abort', cancel, {once:true});
  });
}

export function createRangeSource(source, {timeoutMs=10000, attempts=3, retryDelayMs=250, onRetry=()=>{}}={}) {
  const pending = new Set();let closed=false;
  async function request(offset, length, signal, etag) {
    if (closed || signal?.aborted) throw aborted(signal);
    const controller = new AbortController();pending.add(controller);
    let timer, cancel;
    try {
      return await new Promise((resolve, reject) => {
        cancel = () => { const error=aborted(signal);controller.abort(error);reject(error); };
        signal?.addEventListener('abort', cancel, {once:true});
        timer=setTimeout(()=>{
          const error=new DOMException('Map range request timed out after '+timeoutMs+' ms', 'TimeoutError');
          controller.abort(error);reject(error);
        },timeoutMs);
        Promise.resolve().then(()=>source.getBytes(offset,length,controller.signal,etag)).then(resolve,reject);
      });
    } finally {
      clearTimeout(timer);signal?.removeEventListener('abort', cancel);pending.delete(controller);
    }
  }
  return {
    getKey:()=>source.getKey(),
    async getBytes(offset,length,signal,etag) {
      for(let attempt=1;attempt<=attempts;attempt++) {
        try { return await request(offset,length,signal,etag); }
        catch(error) {
          if(closed || signal?.aborted)throw aborted(signal);
          if(attempt===attempts || !retryable(error))throw error;
          onRetry({url:source.getKey(),offset,length,attempt,reason:error.name||'Error'});
          await pause(retryDelayMs*attempt,signal);
        }
      }
    },
    destroy(){closed=true;for(const controller of pending)controller.abort();pending.clear();}
  };
}

export function prepareArchive(protocol, pmtiles, url, options) {
  let archive=protocol.get(url);
  if(!archive){archive=new pmtiles.PMTiles(createRangeSource(new pmtiles.FetchSource(url),options));protocol.add(archive);}
  return archive;
}
