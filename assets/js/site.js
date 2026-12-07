/* Effet machine à écrire sur le slogan du hero */
(function () {
  var el = document.querySelector('.hero-tag[data-type]');
  if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var text = el.getAttribute('data-type').replace(/-/g, '\u2011'), i = 0;
  el.textContent = '';
  el.classList.add('typing');
  (function type() {
    el.textContent = text.slice(0, ++i);
    if (i < text.length) setTimeout(type, 45 + Math.random() * 40);
  })();
})();
