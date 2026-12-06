// Exposed ONLY to file:// internal pages (new tab, settings). Web pages get nothing.
const { contextBridge, ipcRenderer } = require('electron');
if (location.protocol === 'file:') {
  const inv = (c) => (...a) => ipcRenderer.invoke(c, ...a);
  contextBridge.exposeInMainWorld('xerInternal', {
    net: { status: inv('net:status'), add: inv('net:add'), remove: inv('net:remove'), mode: inv('net:mode'), doh: inv('net:doh'), ip: inv('net:ip') },
    dash: { get: inv('dash:get'), set: inv('dash:set'), reset: inv('dash:reset') },
    game: { get: inv('game:get'), set: inv('game:set'), restart: inv('game:restart') },
    ext: { list: inv('ext:list'), add: inv('ext:add'), toggle: inv('ext:toggle'), remove: inv('ext:remove') },
    data: { clear: inv('data:clear') },
    perms: { list: inv('perm:list'), set: inv('perm:set'), forget: inv('perm:forget'), forgetSite: inv('perm:forgetSite'), reset: inv('perm:reset') },
    zoom: { list: inv('zoom:list'), forget: inv('zoom:forget'), reset: inv('zoom:reset') },
    ai: { get: inv('ai:get'), set: inv('ai:set'), models: inv('ai:models') },
    games: { list: inv('games:list'), add: inv('games:add'), remove: inv('games:remove'), restore: inv('games:restore'), launch: inv('games:launch'), nettest: inv('games:nettest'),
             onChanged: (fn) => ipcRenderer.on('games:changed', () => fn()) },
    perf: { start: inv('perf:start'), stop: inv('perf:stop') },
    hub: { info: inv('hub:info'), pull: inv('hub:pull'), cancel: inv('hub:cancel'), del: inv('hub:delete'), persona: inv('hub:persona'), use: inv('hub:use'),
           onProgress: (fn) => ipcRenderer.on('hub:progress', (_, d) => fn(d)) }
  });
}
