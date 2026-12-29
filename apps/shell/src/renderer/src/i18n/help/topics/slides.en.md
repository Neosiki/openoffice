# Slides: presentations

Slides is the presentation editor: it opens and saves .pptx files.

**Review → Password to open** (`.pptx`). Changes apply when you save. Previously saved copies keep their passwords.

## The interface

- **Ribbon**: the Home tab carries insert & format (text box/shape/picture/table/chart), font & paragraph, align & arrange (z-order, align, distribute).
- **Thumbnail rail** (left): click to switch, drag to reorder, context menu for new/duplicate/delete.
- **Canvas**: WYSIWYG editing; drag, scale handles, guides.
- **Notes**: per-slide speaker notes, kept in export flows.

- **Comments**: review comments live in the pptx. The comments pane shows the current slide by default — switch it to **all pages** to review every slide, and the AI reads them when you ask.

## Ribbon tabs

The tab strip (macOS starts at Home; Windows adds a File tab):

- **Home**: clipboard, slides and layouts, font and paragraph, align & arrange, find. The small button at the end of the font and paragraph groups opens the full **Font** or **Paragraph** dialog; Font sets Latin and East Asian letters apart. **Paste** ▾ has **Paste Special**, and **Find/Replace** ▾ has **Replace Font**, which swaps a font in the whole deck.
- **Insert**: text box, table (rows/columns selectable), pictures, page number, a jump button (click it while presenting to jump to a slide) and more. **Equation** and **Symbol** go in where you are typing.
- **Draw**: the **pen** (hand-draw on the slide, saved as ink on the page) and the **highlighter** (translucent, thicker strokes), with pen width; click the tool again to cancel.
- **Design**: themes, color scheme and background; masters and layouts.
- **Transitions**: pick how the current slide comes in. **Effect Options** sets the direction; next to it are the length and the sound. **After** moves the show on by itself once that time is up. **Apply To All** gives every slide the same transition; **None** removes it.

![The Transitions tab](img/slides-transitions.png)

- **Animations**: **Entrance**, **Emphasis** and **Exit** effects for the selected objects, and **Path Animation** to move them along a path. **Effect Options** sets the direction and whether text comes in at once or paragraph by paragraph; **Trigger** starts an effect with a click on another object. The **Animation Pane** lists the effects in order with their timing. **Preview** plays them on the canvas; **None** removes them.

![The Animations tab](img/slides-animations.png)

Try it: select the title text box ▸ Animations tab ▸ pick an entrance effect ▸ **Preview** plays it on the canvas.

- **Slide Show**: present from the start or the current slide, plus show settings. A deck saved with slide timings moves on by itself; choose otherwise in **Set Up Slide Show**.
- **Review**: **new comment** on the current slide (written into the pptx, visible in PowerPoint). **AutoCorrect** sets what is corrected as you type.
- **View**: **Normal** (thumbnails + canvas), **Outline** (browse and jump by text), **Slide Sorter** (grid overview, double-click to edit), **Reading** (full-screen, page by page; Esc exits); plus **Slide Master**, **Presenter View**, **Custom Show**, **Hide Slide**, and toggles for **Ruler**, **Gridlines**, **Guides**, **Notes** and the **Thumbnail Pane**. Zoom in/out/100% and **Fit Window** live here too.
  - Those toggles are per session — they come back on their default when you reopen the app. The exceptions are the ones you would not want to lose: **guide positions** are saved with the deck, and the thumbnail pane remembers its width.
  - **Custom Show** picks which slides a kiosk run plays, and is saved with the deck.

## Typing text

- Start a line with `- `, `* ` or `1. `, type some text and press Enter: it becomes a list. Backspace at the start of an item takes its bullet off, and Tab moves it in a level.
- As you type, `1/2` becomes ½, the st of `1st` is raised, `--` becomes a dash and straight quotes turn curly. Press Ctrl+Z (⌘Z) right away to get back what you typed. **Review → AutoCorrect** turns each of these off.
- A Latin font picked for mixed text changes the Latin letters and numbers only; Korean, Chinese and Japanese text keeps its own font. A Korean font changes both.

## Tables

- Select a table and the ribbon gets two more tabs. **Table Design** has the table styles, shading and borders. **Table Layout** inserts and deletes rows and columns, merges and splits cells, and sets sizes, alignment and margins.

![Table Design](img/slides-table-design.png)

- Point just outside the edge of a table and an arrow appears. Click to select that whole row or column, or drag to select several. With whole rows or columns selected, Backspace removes them and Delete clears only their text.
- Drag the line between two columns to change their widths, or double-click it to fit the column to its text. Hold Shift while dragging a corner of the table and the text grows or shrinks with it.

## Right-click menus

The menu follows where you right-click:

- **On empty canvas**: new slide (layout selectable), cut/copy/paste the slide (also **paste as picture** and **paste keeping source formatting**), duplicate/delete/hide slide, **add section** (before), section rename/move up/down/remove/collapse-all/expand-all, **format background** / **change background image**, reset slide layout.
- **On a selected element**: edit text, hyperlink, size & position, **align** (left/center-h/right/top/center-v/bottom) and distribute horizontally/vertically, bring to front / send to back, group/ungroup/regroup, flip horizontal/vertical, crop picture / replace picture / save as picture, change shape, **set as default shape**, edit points; text elements also get bold/italic/underline/bullets/numbering. While you edit text, the **Font…** and **Paragraph…** dialogs open from here too.
- **On a selected table**: insert rows/columns (above/below/left/right), delete rows/columns, merge cells, split cells into the number of columns and rows you enter, **cell shading**, cell content anchoring (top/middle/bottom).

## Content

- Text boxes, shapes (fill/stroke/shadow), pictures (crop/replace), tables, charts (column/bar/line/pie..., editable data).
- **Chart Design** tab: appears when a chart is selected. **Quick Layout** arranges the title, legend and labels in one go, and **Change Chart Type** switches to another kind. In a selected chart, click a bar or line to pick its series, and once more to pick that one alone and give it its own color.
- **SmartArt Design** tab: appears when a SmartArt graphic is selected. Add or move items and change the layout, colors and style. Double-click an item to edit its text in place, or open the **Text Pane** to edit it as a list. Select a text box and choose **Convert to SmartArt** on the Home tab to turn its list into SmartArt.
- Masters and layouts: unify fonts, placeholders and backgrounds; new slides inherit the chosen layout.
- Theme colors and fonts follow the theme.

## AI generation

- The **Slides** tile on Home: give a topic or outline and the AI builds the deck.
- When there is no way to make pictures (neither your ChatGPT plan through the Codex program nor an image provider key), the AI cannot generate pictures, and a deck uses pictures found by image search instead; see [AI models and settings](help://ai-models). With Google Antigravity connected, pictures can also be made on your Google AI plan.
- Keep adjusting with the AI panel afterwards.
- Right-click a text selection or a picture/video/audio element ▸ **Hide the selection from AI** to keep it out of the model's eyes (details in the AI panel chapter); a slide with hidden content skips the automatic screenshot check.

- Open **Template** in the AI assistant to search by name or filter by purpose. Preview the cover, body, and table or diagram, then choose **Use this style** for the next slides the AI generates.

## Present and export

- **Export to PDF**: page-by-page rasterization in a hidden window, with progress and a timeout watchdog for big decks.
- Image export: PNG per page.
- **Export as Video (MP4)** (File menu): makes a video with the transitions, animations, videos and sounds. It can use the narration and timings you recorded.
- **Slide Show**: present full screen. Pick a pen or highlighter from the right-click menu, and choose at the end whether to keep what you drew on the slides. What you set in **Set Up Slide Show** (looping, which slides, how they advance) is saved in the file.
- **Record** (**Slide Show** tab): record your voice and the time of each slide as you present. Choose to keep it and the sound goes into the document. It is not sent anywhere.
- **Playback** tab: appears when a video or sound is selected. Trim it, set its volume, looping and start, or play it across all slides.

## Saving

Full.pptx round-trip: untouched pages stay byte-identical; notes, masters and annotations persist.
