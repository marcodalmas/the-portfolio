// theme.js — Tema chiaro o scuro. Caricato in testa alla pagina, prima dello stile: così di sera non lampeggia di bianco.
// 'sun' (alba e tramonto, come The Ledger) è la scelta di partenza; 'auto' segue iPhone e Mac. Vale per il dispositivo, non si sincronizza.
window.tpTheme = (function () {
  var KEY = 'tp.theme', mq = matchMedia('(prefers-color-scheme: dark)');
  // Alba e tramonto (algoritmo NOAA) per il centro Italia, senza chiedere la posizione. Stesso calcolo di The Ledger: le due app cambiano insieme.
  function sun(date) {
    var lat = 41.9, lon = 12.5, rad = Math.PI / 180, day0 = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    var N = Math.round((day0 - Date.UTC(date.getFullYear(), 0, 1)) / 86400000) + 1, g = (2 * Math.PI / 365) * (N - 1);
    var eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    var decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    var ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)) / rad;
    return { rise: new Date(day0 + (720 - 4 * (lon + ha) - eq) * 60000), set: new Date(day0 + (720 - 4 * (lon - ha) - eq) * 60000) };
  }
  function mode() { try { return localStorage.getItem(KEY) || 'sun'; } catch (e) { return 'sun'; } }
  function resolve() {
    var m = mode(), now, t;
    if (m === 'light' || m === 'dark') return m;
    if (m === 'auto') return mq.matches ? 'dark' : 'light';
    now = new Date(); t = sun(now); return now >= t.rise && now < t.set ? 'light' : 'dark';
  }
  function apply() {
    var r = resolve(), root = document.documentElement, meta = document.querySelector('meta[name=theme-color]');
    if (root.dataset.theme !== r) root.dataset.theme = r;
    if (meta) meta.setAttribute('content', r === 'dark' ? '#0f1516' : '#ffffff');
  }
  apply();
  setInterval(apply, 60000);
  mq.addEventListener('change', apply);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) apply(); });
  window.addEventListener('pageshow', apply);
  return { mode: mode, sun: sun, set: function (m) { try { localStorage.setItem(KEY, m); } catch (e) {} apply(); } };
})();
