# lfinnerty.github.io

Source of https://lfinnerty.github.io, built with [al-folio](https://github.com/alshedivat/al-folio) (Jekyll).
Pushing to `main` runs `.github/workflows/deploy.yml`, which builds the site into the `gh-pages` branch that GitHub Pages serves.

## Where things are

| What | File |
|---|---|
| Page text | `_pages/*.md`, `_pages/data_browser.html` |
| Name, URL, site settings | `_config.yml` |
| Social icons, CV link | `_data/socials.yml` |
| Code page repositories | `_data/repositories.yml` |
| Publications | `_bibliography/papers.bib` |
| CV | `assets/pdf/` |
| Data browser | `assets/js/data_browser.js`, data in `assets/json/data_browser/` |

## Updating

Publications, from ADS (token in `~/.ads/dev_key` or `ADS_API_TOKEN`):

```bash
python bin/update_ads_bib.py
```

Data browser, from a KPIC-XCORR checkout (needs its Python environment: numpy, pandas, dash):

```bash
python bin/export_data_browser.py /path/to/KPIC-XCORR-Rebase
```

Local preview (Ruby, ImageMagick and Node.js, e.g. in a conda environment):

```bash
bundle install
bundle exec jekyll serve
```

then open http://localhost:4000.
