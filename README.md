# maxxxzdn.github.io

Hand-written HTML and CSS. No framework, no build step, no JavaScript except the
Triton slideshow.

- `index.html`, `publications/`, `blog/`, `repositories/`, `news/`: one page each.
- `style.css`: the only stylesheet, shared by every page.
- `fonts/`: self-hosted Inconsolata, Latin subset (SIL OFL, see `fonts/OFL.txt`).
- `img/`: images used by the pages (WebP).
- Social icons on the home page are inline SVG: Font Awesome Free 5.15.4 (CC BY 4.0) and the Google Scholar glyph from Academicons 1.9.1 (SIL OFL).
- `blog/cscnns.html`, `blog/implicit_kernels.html`: older stand-alone project pages with their own assets under `assets/`.

To preview locally: `python3 -m http.server` in this folder.

Pushing to `master` publishes the files as they are to `gh-pages` (see `.github/workflows/deploy.yml`).
