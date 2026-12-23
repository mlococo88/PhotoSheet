# PhotoSheet

Build printable photo sheets in the browser. Add photos from your phone or
computer, put them in order, write a description for each one, and export a PDF
with a proper header (title, project details, logo) and footer (your text and
page numbers).

Everything runs on your device. Photos are never uploaded anywhere.

## Using it

1. **Add photos**:
   - **Phone**: tap *Add photos* (photo library or files) or *Camera*.
   - **Computer**: drag photos or whole folders onto the page, or use
     *Add photos* / *Add folder*.
2. **Arrange**: drag the ⋮⋮ handle to reorder, or use ↑ ↓. *Sort by name* and
   *Sort by date taken* reorder everything at once. ⟳ rotates a photo 90°.
3. **Include or leave out**: untick *Include in report* on a photo to keep it in
   the list but leave it out of the PDF, the photo index and the numbering.
   Tick it again to put it back. ✕ removes a photo; tap **Undo** in the message
   that follows (it stays for 10 seconds) if you didn't mean to. *Remove all*
   can be undone the same way.
   - **Sections**: *+ Section* on a photo adds a heading above it, such as
     Level 1 or Roof, and *Add section* adds one at the end for the photos you
     add next. Photos belong to the heading above them. Each section starts a
     new page with its heading, and the photo index is grouped the same way. ↑
     and ↓ on a heading move the whole section; dragging it changes where the
     section starts; ✕ removes the heading and keeps the photos. Sorting stays
     inside each section, and sections with no photos aren't printed.
4. **Mark up**: tap ✎ on a photo to draw arrows, circles, boxes, freehand
   lines and text labels on it, in red, yellow, blue, white or black and three
   sizes. *Undo* takes back the last mark. The original photo is kept, so you
   can reopen the markup later to change or clear it.
5. **Describe**: type a description under each photo. The date taken is read
   from the photo's EXIF data when it's there, and you can edit it.
6. **Project info** (button above the preview): title, project, location,
   client, date and prepared by. **Header & page**: your company logo (top-left
   corner, with a size slider), a theme for the header and footer (Classic,
   Banded, Title block, Minimal, Accent line, Centered, Corporate or Outlined;
   most take an accent colour), footer text, paper (Letter, A4, Legal),
   orientation, photos per page (1, 2, 3, 4, 6 or 8), the first photo number,
   PDF photo quality (Full, Email-friendly or Smallest; in a test, 10 photos
   came to about 12.7 MB, 2.2 MB and 1 MB),
   and what to show. Both open in a window you close with *Done*; the preview
   updates as you type.
   - **Company presets** (top of Header & page): *Save as preset…* keeps this
     report's logo, theme, accent colour, footer text and "Prepared by" under a
     name. Pick it from the list to use it in any report. To change a preset,
     save again under the same name. Reports copy from a preset, so changing or
     deleting one never alters a report.
7. **Photo index**: tick *Include photo index at the front* to start the PDF
   with a table of every photo: number, description, date taken and the page
   it's on. Untick it to leave the index out.
8. **Preview** shows the pages exactly as they'll print. **Export PDF** saves
   the file.

## Reports

You can keep as many reports as you like. Tap **Reports** at the top to see
them all, open one to change a caption or add photos, start a **New report**
(your logo, footer, "Prepared by" and page setup carry over from the report
you made most recently, never from one someone else sent you), or delete one. Everything saves
automatically as you go, and the report you had open last opens again next
time.

Reports are stored in the browser on the device you made them on.

## Backing up

**Reports → Back up all reports** saves every report, photo and company preset
in one `.photosheet` file. Keep it somewhere other than this device, because
clearing the browser's data deletes your reports. The Reports window shows when
you last backed up, in red after two weeks.

**Restore backup…** adds everything in the file that isn't on the device. If a
report is in both places but was edited at different times, PhotoSheet shows the
dates and asks which to keep. Use it to move to a new phone or computer too.

## Working offline

Open PhotoSheet once with a connection and it keeps a copy of itself, including
the iPhone photo converter. After that it opens and makes PDFs with no signal.
**Reports** shows *Ready to work offline* when the copy is in place. With a
connection, it always opens the latest version.

To install it like an app, use the browser's *Install* button on a computer or
Android, or Share → Add to Home Screen on an iPhone. **On an iPhone the installed
app has its own storage**, separate from Safari: back up in Safari, then restore
in the installed app to bring your reports across.

## Sharing a report

To send a report to someone else, or move it to another device, open
**Reports** and tap **Export report file**. On a phone this opens the share
sheet (Mail, Messages, AirDrop, Save to Files); on a computer it downloads a
`.photosheet.json` file. The file holds everything, photos included (about
1 MB per photo).

The other person opens PhotoSheet, taps **Reports → Import report file** (or
drags the file onto the page), makes their changes or adds photos, and
exports it back. When you import a report you already have, PhotoSheet asks
whether to replace your copy or keep both, shows the file's title and when it
was saved, and warns when the title has changed (it may be a different job).
A copy you keep alongside yours becomes a separate report, so the two never
replace each other later. Reports opened from a file are marked "From a
shared file" in the list.

To start your own report, use **New report** rather than editing a copy of
someone else's file: a copy still counts as their report.

Edits aren't merged: if two people change the same report at the same time,
the copy that's imported last wins. Pass the file back and forth rather than
editing it in two places at once.

On an iPhone, Safari can clear storage for websites you haven't opened in a
while. It keeps storage for apps on the Home Screen, so installing PhotoSheet
(see above) is safer than using it in a Safari tab.

## Notes

- Large photos are scaled to 2400 px on the long edge when they're added, which
  keeps PDFs a reasonable size and is still sharp at full-page print size.
- iPhone HEIC photos work in every browser. Safari opens them directly; in
  other browsers (Chrome, Edge, Firefox) the first HEIC photo downloads a
  converter (heic-to, about 3 MB, then cached), so that first time needs an
  internet connection.
- The date taken is read from the photo's own camera data (EXIF in JPEG and
  HEIC, or XMP from editing apps; the app reads these itself, so it works
  even if a library fails to load), never from the
  file's date (that's usually when it was copied to the computer). Photos
  without camera data (screenshots, photos sent through some apps) are left
  blank to type in. To correct dates on photos already in a report, use
  **Fix dates…** and pick the original files; they're matched by file name.
- The PDF uses Helvetica, so characters outside Latin-1 (e.g. emoji, CJK) won't
  show in the PDF.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | The whole app. Libraries (jsPDF, SortableJS, exifr, and heic-to when a HEIC photo is added) load from CDNs |
| `sw.js` | Keeps a copy of the app on the device for working offline. Lists the same library addresses as `index.html` |
| `manifest.webmanifest`, `icon*` | Name and icons for the installed app |
| `tests/smoke.mjs` | Smoke test: photos, sections, undo, presets, PDF, sharing, backup and restore, offline |

## Running locally

Open `index.html` in a browser, or serve the folder (e.g. `npx serve .`). To
host it, publish the folder with GitHub Pages (Settings → Pages → deploy from
`main`).

## Testing

```sh
npm install
npx playwright install chromium
npm test
```

The test serves the libraries from `node_modules` instead of the CDNs, so it
runs without network access. GitHub Actions runs it on every push
(`.github/workflows/smoke.yml`).
