# Translating Lore-a-More stories

Every story is kept in three languages: Russian (ru), German (de) and English (en). One of them is the
original, named in the story's `meta.json`; the others are translations of it. Claude writes the
translations here, in the terminal, by these rules, and loads them straight into the app. The app itself
never translates anything.

## Files

    stories/<story code>/meta.json   { "original": "en", "title": "…", "importId": "legend-04" }
    stories/<story code>/ru.md
    stories/<story code>/de.md
    stories/<story code>/en.md

Each `.md` file: `# Title`, then each scene under its id from the app (`## s1`, `## s2`, …). Words after the
id are a note for people and aren't shown. Every language has the same scenes, in the same order.
An insert such as `{{flag-shots}}` stays on a line of its own, unchanged, in the same place in every language.

    node scripts/story-languages.ts export SP-XXXXXX   # the story's text from the app, as a file to start from
    node scripts/story-languages.ts export --all       # every published story (existing files are kept)
    node scripts/story-languages.ts check              # read every folder, report problems
    node scripts/story-languages.ts import SP-XXXXXX   # load into the dev app (add --prod for production)

"Translate story <code>" means: translate the original into the missing languages by the rules below,
write the files, update GLOSSARY.md, and load them.


## Rules

### Status
- The original can be in any of the three languages; `meta.json` names it. Wherever these rules say "English", read "the original language".
- Claude makes the translations here in the terminal; the app has no automatic translation. They are published directly, without review before loading.
- Under every translated text the app shows one small line in the reader's language, naming the real original language ("Автоматически переведено с английского.", "Automatisch aus dem Russischen übersetzt."). There is no such line under the original.
- Under a translated title, the original title is shown in a small line.
- Never overwrite the original. Earlier versions of a translation are kept by git; nothing else is needed.

### 1. Translate, don't retell
- Keep every event, character, motive, detail and line of dialogue. Do not add, cut, soften, explain or modernise. If something is dark or strange in English, it stays dark or strange.
- Keep the same paragraphs, in the same order, with the same scene breaks. One English paragraph = one translated paragraph.
- Do not add morals, comments or explanations that are not in the source.

### 2. Write for reading aloud
The text will be read aloud by a parent to a child of about 6–12. It must sound like a story told in that language, not like a translation.
- Use natural word order and sentence structure of the target language; never copy English sentence structure.
- Prefer short and medium sentences. A long English sentence may become two sentences if it reads better aloud — without losing anything.
- Prefer concrete, everyday words over abstract or bookish ones. Avoid bureaucratic language.
- Use verbs rather than nouns made from verbs ("sie kämpften", not "es kam zum Kampf"; «они бились», not «произошла битва»).
- Avoid calques and literal idioms. Replace an English idiom with the natural equivalent in the target language, or with plain words.
- Keep the rhythm: repetitions, threes and refrains in the source stay repetitions in the translation.
- Keep the tone of the story (calm, mysterious, spooky, funny) — the translation must feel the same.
- Before saving, read the text through as if aloud: any sentence that makes the reader stumble gets rewritten.

### 3. German
- Narrative past tense: Präteritum ("Es war einmal ein Riese, der lebte…"), not Perfekt.
- Dialogue in German quotation marks: „…“
- Address forms: characters use "du" or "Ihr/Sie" as fits their relationship and period (a peasant to a knight: "Ihr"); the narrator never addresses the reader formally.
- Avoid long noun chains and very long Nebensätze; split them.
- Traditional opening/closing formulas: „Es war einmal…“, „…und wenn sie nicht gestorben sind, dann leben sie noch heute.“ — only where the story itself has an opening/closing formula.

### 4. Russian
- Tone: a good Russian folk-tale retelling — literary, warm and simple. Not archaic, not slang, not bureaucratic.
- Narrative past tense, mostly perfective verbs for events.
- Dialogue with dashes on a new line (— Кто здесь? — спросил рыцарь.), and «ёлочки» for quotations inside the text.
- Use diminutives only where the English has a matching tone (little, small, dear); do not add them for "cuteness".
- Traditional formulas: «Жили-были…», «Вот и сказке конец…» — only where the story itself has an opening/closing formula.
- Use «ё» where it helps correct reading aloud (ещё, всё).

### 5. Names and places
- Place names: use the established name in the target language if it exists (Frankfurt → Франкфурт, Cologne → Köln/Кёльн). Otherwise keep the local name; in Russian, transliterate by its local pronunciation (Eppstein → Эппштайн, Felsenmeer → Фельзенмеер).
- On first mention of a place whose name has a meaning that matters for the story, give the meaning once in brackets (Felsenmeer — «море скал»).
- People's names: keep the original form; in Russian, transliterate (Bertha → Берта, Eppo → Эппо). Saints, kings and well-known figures: use the established form (Charlemagne → Karl der Große / Карл Великий).
- Legendary beings: use the word from that language's own folklore tradition (giant → Riese / великан; water spirit → Nix / водяной only if the being really matches, otherwise a neutral word such as «водяной дух»). Keep the same word for the same being in every story — see the glossary.
- Dates, numbers and measurements: copy exactly; format them for the language (12. Mai 1342 / 12 мая 1342 года).

### 6. Glossary
- Keep a file GLOSSARY.md: one line per recurring being, place and key term with its German and Russian form.
- Always check the glossary before translating, and add every new decision to it, so the same giant, devil or linden tree is named the same way across all stories.

### 7. Never translated
- Source records (collector, collection title, archive, citation).
- Illustrator names and credits.
- The original-language title — it stays shown next to the translated title.
- Story codes, motif and tale-type tags.

### 8. Process
1. Check GLOSSARY.md, then translate the whole story following these rules.
2. Add every new name, place and term decision to GLOSSARY.md.
3. Load the files (`node scripts/story-languages.ts import <code>`), without showing them first.
4. Report briefly: names and places decided, new glossary entries, any sentence you were unsure about.
