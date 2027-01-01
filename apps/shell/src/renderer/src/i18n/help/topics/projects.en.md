# Projects

A project is one folder on your PC. Pick a project in an AI panel and the AI works knowing that folder's files, instructions, memory and chats. Keep the documents for one piece of work in one folder, and a chat started in Docs can carry on in Hangul or Slides, without explaining the background again in every document.

A project opens as a tab of its own, where you keep the documents of one piece of work in line. When a date, time, amount or place that several documents share changes, the app finds the old one in each document and changes them all at once. It does this on your PC without AI, so it also works with AI turned off.

## Picking a project

- In every editor's AI panel, the name of the current project sits at the left, below the input. With none picked it reads **No project**. **Ask AI** on Home asks about your starred files and has no project.
- Click it to open the list: **Pinned** and **Recent** projects, **New project**, **Add folder** and **No project**. Type in the box at the top to search; when no project matches, you can create a new one with that name.
- Hover a row for pin, **Open folder** and **Remove from list**. Removing a project from the list leaves the folder and its files as they are.
- A project whose folder was moved or deleted shows dimmed as **Folder missing**. Click it and pick the moved folder to carry on with the same project.
- Open a document inside a project folder and that project is already picked. Switch that document to **No project** and it stays that way the next time you open it. A project you pick for a document outside the folder is remembered for that document too.
- The project you pick applies from that panel's next request. Changing it in the middle of a chat starts a new chat; the chat you were in stays where it was.
- With a project picked, there is a small button with only an icon next to its name. Point at it to see its name, **Open the project**. It opens the project's tab.

## New project and Add folder

- **New project**: type a name and a folder of that name is made in your default save folder (`Documents\GenOffice` at first; you can change it in Settings). **Create somewhere else…** lets you choose another place. If a folder of that name already exists, you are asked whether to use it as the project, and **Use this folder** starts with it. If that folder is already a project on your list, it just opens, without asking.
- **Add folder** (**Use an existing folder** on Home's Projects screen): use a folder you already have. Its subfolders are included. A whole drive, your whole user folder, and folders that hold sign-in data or the app's data cannot be chosen.
- Open a document inside a project folder that is not on your list and "This document is in the project folder '…'" appears below the input with a **Use** button. Clicking it is the same as Add folder.
- When a folder you got from someone else already holds instructions or memory, `AGENTS.md` or `CLAUDE.md`, or chats written on another PC, the app shows them once and asks. **View all** lets you read everything first. **Use with instructions** uses all of it. **Use without instructions** keeps those instructions and that memory away from the AI, hides chats from other PCs, and stops adding memory; reading files still works. You can switch later with **Use instructions too** in the project's settings. **Cancel**, or closing the question without choosing, does not add the folder.
- After that it does not ask again. If the instructions or memory change outside GenOffice, the AI panel shows "The instructions changed" once, and **View** opens that part of the project's settings.

## The project's tab

Open a project from **Projects** on Home, or with **Open the project** in an AI panel. The project chat is on the left and your documents are in the middle.

- **Documents you make** are kept in line with each other. The first time, the tab asks you to pick them. **Skip** leaves it for later. While fewer than two are picked, **Pick documents** under **Shared content** brings the question back. After that, the **Documents** button does. Once you have picked, documents AI makes in this project and documents in the folder that you edit and save in the app join by themselves.
- **Reference documents** are the other files. Aligning never changes them, and AI doesn't change them unless you press **Start** in a plan. Move a document between the two lists by dragging its row or from its menu. It stays where you put it.
- Each row says what is left to do: old places, changed places to check, or **Can't be aligned** and why, such as a password, changes that are not saved, or another program using the file. Home shows the counts next to the project's name.
- You can put the tab beside a document in a split view, but not move it to a window of its own.

## Shared content

**Shared content** is what several documents have in common: dates, times, amounts, and text such as a place or a name.

- **Add shared content** adds one. Text can have a short form, such as "City Hall" for "City Hall, second-floor auditorium".
- The app also finds dates, times and amounts that two or more documents repeat. Press **View**, tick the ones you want, correct their names and add them. **Don't show again** drops one for good. The app does not suggest text.
- When a suggested amount is also in an Excel cell, the two can be linked. The app tells you when that cell changes, and the shared content changes only when you press **Change**.
- **Edit** changes a value. The app remembers the old one and looks for it in the documents you make. If no document has the value you added, it asks what the documents say now.

## Places to align

**View places to align** shows what would become what in each document. Nothing has changed yet.

- The same value is found in different forms, such as "March 13, 2027", "Sat, 13 March 2027" and "2027-03-13". The new one is written the way that document writes it, with the right weekday.
- Places the app is sure of are ticked. Others, such as a date after "last year" or a number without a currency, are not, and the reason is shown.
- **Align N places** changes the ticked places. Only the letters change, and the formatting stays.
- A sure place you untick, or one where you press **Leave as it is**, is no longer counted as old. **Show again** brings it back.
- **Similar text** and **To change yourself** are places the app only shows, such as text in a formula. Open the document and change them there.
- A document that is open is opened again after aligning, which clears its undo history and what you were typing in its AI panel. A document with changes that are not saved is left out, so save it first.
- In a document with tracked changes nothing is ticked, and what the app changes is not tracked.
- This works for `.hwp`, `.hwpx`, `.docx`, `.xlsx`, `.xlsm`, `.pptx`, `.md`, `.txt`, `.html` and `.xmind` files.

## What is not looked for

When it is done, the app reads the documents again and lists what is left. It does not look for the following, so check them yourself.

- Wording counted from a date, such as "two weeks before the event".
- Text in pictures, link addresses, document properties such as the title and author, and macros.
- Documents it could not read. In reference documents it only counts the old places.

## Changed places and taking back

- The app keeps a copy of a document from before each change, whether you aligned it or had the AI change it. Press **Check** in the document's row to see its changed places.
- **Take back** returns the file to what it was before the latest change, even after the app was closed. If you edited the document after that, the app asks first, because those edits go too. The shared content keeps its value. **Undo taking back** brings the change back.
- **Done checking** deletes the copies. They are deleted after 30 days anyway.
- When you open the document, the changed places are marked in yellow until you press **Done checking** or **Take back**, or send AI a new request there. The marks are never saved, printed or exported. Some places, such as headers and footers, get no mark.

## When you change a value in a document

- Change a shared value by hand in one of the documents you make and save it, and a line above the document says how many old places the others still have.
- **View places to align** takes your value into the shared content and opens the places. **Only in this document** leaves the other documents alone. If you close the line, the document's row shows **Another value here** with **Decide**.
- Ctrl+F6 goes from the document to that line, and Esc goes back.
- An amount changed in an Excel cell as a plain number, without a currency, is not noticed. Change the shared content yourself.

## Shared content and AI

- In a project used with its instructions, the shared content goes along with your requests. Turn off **Send along when asking AI** on a value to leave it out.
- A value that is also written in a document with parts hidden from AI is not sent. When the app can't be sure, for example because another document has changes that are not saved, that request goes without any shared content.
- Tell the project chat that something changed, such as "the event moved to March 21", and AI proposes it on a card, **Change the shared content**. The shared content changes only when you press **Change and view places to align**, and the documents only when you align them.

## Handing over work

In the project's chat, say something like "Prepare this year's documents from last year's spring workshop". The AI splits the work into documents, and the app writes them in the background. They can be new documents, or changes in the ones you have, as described under **Changing documents you have** below. You can hand over up to twelve Hangul, Word, Excel, PowerPoint and Markdown documents at once.

- With two or more documents, with values for the shared content, or when a document you have is to be changed, **Check this before it starts** opens first. Use **Take off** for a document you don't want and **Edit** for a date or a place, then press **Start**. Nothing is written before that. A single new document starts right away.
- **One after another** finishes one document before the next. **At the same time** is done sooner but uses up your subscription limit sooner too, and the rest wait if the PC runs low on memory. Free AIs, AIs on your own PC, Antigravity and GitHub Copilot write one document at a time.
- Writing goes on while you open other documents or close the project's tab. The rows under **Documents you make** show how far each one is, and **Stop** stops it.
- When something is in none of the files, the AI asks once for each document. Press **Answer** in its row. What you leave open stays in the document as ○○○.
- If a limit is reached or a connection can't go on, the documents written with that AI stop. No other AI takes over by itself, and nothing starts again until you press **Go on**, even when the limit is lifted.
- Closing the app stops the work. The app asks once if documents are still being written. The next time you open it, the stopped documents are still there, and the ones already made are not made again.
- A finished document is marked **New document** until you open it. Open it and check that what the AI wrote is right.
- The AI that writes the documents reads only the files of this project. It can't search the web or add photos, and it uses none of your MCP servers or skills.
- New documents are saved at the top of the project folder. What was written so far and your answers stay on this PC only, until the document is made.

## Changing documents you have

In the project's chat, say something like "Lunch is a buffet now, put that into the documents", and the AI finds the documents that mention it and changes them. Before a document you have is changed, the plan is always shown, even for a single one, and nothing changes until you press **Start**.

- Ask for "this year's report from last year's", and the AI changes a copy. The old document stays as it is, and its formatting, tables and pictures are kept in the new one. In the plan you can switch from **Change a copy** to **Write anew**.
- The AI changes text, paragraphs and table rows, and in Excel files values, formulas and rows. It can't change formatting, pictures, charts or the columns of a table, or add new tables or slides. Open the document and change those there.
- You can keep writing in the document and save it while the AI works on it. If it has changes that are not saved, the AI waits until you save. If another program such as Word has it open, the AI waits until it is closed there. When the changes go in, a document you have open is opened again, which clears its undo history.
- When it is done, press **Check** in the document's row to look at each place the AI changed. If it is right, press **Done checking**. If not, press **Take back**.
- Places you edited and saved yourself in the meantime stay as you wrote them. Under **Not put in** you see your text and the AI's side by side, and **Use what AI wrote** changes just that place. Where the app finds no place for a text, use **Copy text** and put it in yourself.
- Documents that can't be changed are listed in the plan with the reason. A document with tracked changes, with parts hidden from AI, with a password or a signature, or one that is not downloaded to this PC is neither changed nor copied. A read-only file can only be copied and changed.
- A document you made a reference document yourself is not changed either. Press **Move to the documents you make** in the plan to allow it. Any reference document the AI changes moves to the documents you make.
- When a file the AI read for one of these documents changes later, the document's row tells you. **Bring up to date** makes a plan that puts the changes in, and nothing changes until you press **Start**. **Leave as it is** means you are not told about that change again.

## Instructions and memory

- **Instructions** are the rules for this project, such as "Write reports as bullet points, and never shorten the organisation's name". Write them in the project's settings and press **Save**. If the top of the folder has `AGENTS.md` or `CLAUDE.md`, they are read as well, and you can turn them off in the project's settings.
- While the instructions are empty, you can use **Draft with AI**. The AI reads the beginning of the documents you pick and suggests sentences on how you work; you pick them, change them and add them. In the project's chat, a request such as "From now on, leave the contact name out of notices" brings up a card, **Add this to the instructions?** Either way, the instructions change only when you press the button.
- **Memory** is notes the AI writes during chats: facts, preferences and decisions that will help later, one line each with the date. Each time it writes one, the AI panel shows "Remembered: …" with a **Remove** button. If that note has already been deleted, the line reads "Memory removed: …" and has no **Remove** button. It does not ask you first.
- When the memory grows long, the AI panel shows "The memory has grown long" with **Tidy up**. Pressing it merges notes that overlap or are out of date. The earlier version is kept, and **Undo** brings it back. Tidying happens only when you press the button, and it sends one AI request.
- In the project's settings you can delete notes, edit the whole memory, and turn memory off. Turned off, nothing new is written and the existing memory is still read.
- Very long instructions lose their end part, and the AI panel tells you so. Memory is always sent in full, however long.

## Files the AI sees

- With every request the AI gets the project's name, its instructions and memory, and a list of the names of the files in the folder. It reads a file's contents itself when it needs them, the same way as an attachment, so parts hidden from AI stay hidden.
- It does not read open documents with unsaved changes, hidden files whose names start with a dot, or the `.ieumoffice` folder.
- To keep a file away from the AI, press **Hide from AI** in the Files part of the project's settings. You can undo it. The file still shows in Home search results.
- In folders synced by OneDrive, Google Drive and the like, files that are not downloaded to this PC show as "Not on this PC". When the AI wants to read one, you are asked first whether to download it.
- Type `@` in the input and "Files in this project" appears after the open documents. Picking one attaches it. See [The AI assistant panel](help://ai-panel).
- New documents the AI makes in a project are saved in the folder of the current document, or at the top of the project folder when you ask in the project chat. If the name is taken, `(2)` is added so no file is replaced.

## Chats

- An AI panel with a project picked shows the current chat's title at the top. Click it for this project's chat list, a search box and **New chat**. Any chat in the list can be picked up again in any editor.
- What was done in another editor shows as one line, such as "Ran 3 tools in Hangul 'report.hwp'". The AI only uses the tools of the editor you are in.
- Opening a document shows the chat last used in that document. If two windows have the same chat open, a message sent in one shows up in the other right away.
- Chats written on another PC are marked **Other PC**.
- You can rename or delete chats in the list. A deleted chat goes to the trash.
- Chats a document had from before this feature are at the bottom of the list, under **Earlier chats in this document**.
- Chats with **No project** are saved per document as before. In Home's Ask AI, the chat ends when you close the app.

## The project's settings

**Settings**, at the top of the project's tab, opens these.

- **General**: the name (renaming it does not rename the folder), the folder path, **Open in File Explorer** (**Show in Finder** on a Mac), the status, and whether AI reads `AGENTS.md` and `CLAUDE.md` and keeps memory. When the project is used without instructions, **Use instructions too** appears.
- **Handing over work**: whether to show the plan before the start (it is always shown before a document you have is changed), the order of writing and how many documents at the same time, whether to keep the PC awake while writing, and notifications. Under **AI to use** you can pick one AI for this project's conversation and another for writing documents. These settings stay on this PC only.
- **Instructions**: the instructions box, and the `AGENTS.md` and `CLAUDE.md` read with it.
- **Memory**: the list of notes, **Edit all** and **Tidy up**.
- **Files**: the files the AI sees and the ones kept from it. Click a file name to open the file.
- **Chats**: this project's chats. Click one to open the document it was last used in and carry on in that AI panel.
- This screen reads the folder again each time it is shown, so a note the AI has just remembered appears without leaving it. If the instructions or memory file changed outside GenOffice while you were editing it, **Save** asks first: **Reload** reads the changed file, and **Save anyway** overwrites it with your edits.

## What stays in the folder, and things to know

- Instructions, memory, shared content and chats are kept as text files in a `.ieumoffice` folder inside the project folder. Move the folder or copy it to another PC and they go along. On another PC, pick it once with **Add folder** in an AI panel or **Use an existing folder** on Home's Projects screen.
- The `.ieumoffice` folder is made only when there is something to write. You can open and edit its files in Notepad.
- The copies from before a change stay on this PC and not in the folder, so another PC cannot take that change back. The text of the files the AI read to make or change a document also stays on this PC, so that the app can tell when one of them changes.
- What you type in a chat can end up in the memory. To keep something out, delete it with **Remove** on the "Remembered" line, or turn memory off.
- If you pick a synced folder as a project, its instructions, memory and chats are uploaded to that service too. The app tells you once, the first time you pick it.
- In a shared folder used by several people, memory and chats can get mixed.
- In a folder the app cannot write to, such as a read-only one, instructions and file reading still work but chats and memory are not saved. The AI panel tells you so. Shared content and the lists of documents can't be changed in such a folder either.
- The Agent window does not use projects yet. The app keeps an agent from reading or changing the files in a folder's `.ieumoffice`, but it can't stop everything a command does. So in a folder with material you do not know, use one of the ways that ask first. See [Agent mode](help://agent-mode).
