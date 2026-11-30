// Click anywhere on a publication box (not on a link, button or the abstract itself) to open or close its abstract.
document.addEventListener('click', function (e) {
  var card = e.target.closest('.pub');
  if (!card || e.target.closest('a, label, input, .abs')) return;
  if (String(window.getSelection())) return; // the reader is selecting text
  var box = card.querySelector('.links > input');
  if (box) box.checked = !box.checked;
});
