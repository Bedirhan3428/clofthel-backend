const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__CLOFTHEL_DESKTOP__', {
  isDesktop: true,
  platform: process.platform,
  version: '1.9.0',
  searchAndExtractEpisodes: (animeInput, seasonNum = 1) =>
    ipcRenderer.invoke('clofthel:search-episodes', animeInput, seasonNum),
  resolveEpisodeStream: (episodeUrl, fansubPriority) =>
    ipcRenderer.invoke('clofthel:resolve-stream', episodeUrl, fansubPriority),
  fetchEpisodesForAnime: (overviewUrl) =>
    ipcRenderer.invoke('clofthel:fetch-episodes', overviewUrl),
  openExternal: (url) =>
    ipcRenderer.invoke('clofthel:open-external', url),
});
