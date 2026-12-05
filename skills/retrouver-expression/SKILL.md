---
name: retrouver-expression
description: Find a French expression in the user's "Mes expressions françaises" Google Doc from its meaning. Use when the user remembers what a phrase means (in French, English, Arabic or Darija) but not the exact words, e.g. "c'était quoi l'expression pour dire que ça vaut pas la peine", "what was the phrase for snitching", "/retrouver-expression se tromper". Also use to change the saved document link.
---

# Retrouver une expression

The user collects French expressions from films in a Google Doc. Each entry has the expression, an Arabic translation, an English translation, a French explanation and sometimes a source (video link, timestamp, title). This skill finds the entry whose meaning matches what the user describes.

The helper script is `~/.agents/skills/retrouver-expression/phrases.py` (Python 3, standard library only). It keeps the link in `~/.config/retrouver-expression/config.json` and a copy of the document in `expressions.json` next to it. The copy is refreshed automatically after 6 hours.

## Steps

1. Run `python3 ~/.agents/skills/retrouver-expression/phrases.py list`.
   - If it prints `NO_LINK`, ask the user for the link to their Google Doc. Remind them that the doc must be shared as "Anyone with the link can view", because the script reads the public export without logging in. Then run `phrases.py set-link "<URL>"` and run `list` again.
   - If the user just gave a new link, or asks to change the document, run `set-link` with it.
   - If the user says they added expressions recently, or nothing matches, run `list --refresh` to bypass the cache.
2. Each output line is one JSON entry with the fields `expression`, `arabe`, `anglais`, `explication`, and optionally `source` and `lien`.
3. Match on **meaning**, not only on words. The user's description may be a paraphrase, a synonym, a situation ("when someone betrays a secret") or written in another language. Compare it with the translations and the explanation, and think about register (familiar or formal).
4. Answer in the user's language:
   - Best match first: the expression in bold, the English and Arabic translations, one line from the explanation, and the source with its timestamp and link when there is one.
   - Then up to 2 other close candidates, one line each.
   - If nothing fits, say so plainly. You may suggest the usual French expression for that meaning, but label it clearly as not being from their document.

Never edit the Google Doc from this skill. It is read-only.
