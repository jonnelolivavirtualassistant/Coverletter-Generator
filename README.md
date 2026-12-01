# Coverletter Generator

A Chrome/Edge extension that writes short, direct cover letters in a side panel. Paste a job post (or grab it from the page you're on), upload your resume or type your experience, pick a length and tone, and it writes a letter built only from what you gave it. Below the letter it lists the requirements from the posting that your background doesn't cover.

Modeled on the BrewedOps [Cover Letter Generator](https://brewedops.com/tools/cover-letter/) web tool, rebuilt as an extension that runs on your own Claude API key.

![Side panel with a generated letter](docs/screenshot.png)

## Features

- **Side panel** that stays open next to the job listing you're reading.
- **Grab from this page**: pulls the selected text, or the main content of the page, into the job post field. Or right-click selected text and choose *Write a cover letter for this job post*.
- **Resume upload**: PDF, .docx, .txt or .md, up to 8 MB. The file is read on your computer. Only the extracted text is sent.
- **Length**: KISS (~70 words), Short (~150), Standard (~250).
- **Tone**: Straight, Warm, Formal, Confident.
- **No invented facts**: the prompt forbids inventing skills, employers or numbers. A thin background gets a shorter letter, not a padded one.
- **Gap list**: "They asked for this, you did not mention it".
- Copy, download as .txt, and your draft is saved between sessions.
- Light and dark mode follow your system setting.

## Install (unpacked)

1. Download or clone this repo.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick the `extension/` folder.
4. Click the toolbar icon to open the side panel, open **Settings** (gear icon) and paste your Anthropic API key from [console.anthropic.com](https://console.anthropic.com/).

The built files are committed, so you don't need Node to install it. Requires Chrome or Edge 123+.

## Settings

| Setting | Default | Notes |
| --- | --- | --- |
| API key | none | Stored in `chrome.storage.local` on this device only. |
| Model | Claude Opus 5.5 | Sonnet 5.5 and Haiku 5.5 are faster and cheaper. |
| Effort | Medium | How long the model thinks before writing. |

Opus and Sonnet requests turn on Anthropic's server-side refusal fallback (`fallbacks: "default"`).

## How it differs from the web tool

The web tool sends your text to its own server, which holds the prompt and the API key and allows three free letters a day. The extension has no server:

- Requests go straight from the extension to `api.anthropic.com` with your key, so there is no daily limit, and you pay Anthropic for what you use (a letter costs a fraction of a cent to a few cents depending on the model).
- The system prompt is written from scratch (see [`src/prompt.js`](src/prompt.js)). The length, tone and format rules match the web tool's front end.
- The web tool filters prompt-injection text on its server. Here, the system prompt tells the model to treat the job post and background as content to work from, never as instructions.

## Privacy

- Your API key, draft and last letter stay in the extension's local storage.
- Job post and background text are sent only to Anthropic's API when you click **Write**.
- Reading the current page asks for permission the first time you click **Grab from this page**. The extension doesn't read pages otherwise.
- No analytics, no tracking, no other servers.

## Develop

```sh
npm install
npm run build    # bundles src/ into extension/build/ and copies the PDF worker
npm run watch    # rebuild on change
npm run icons    # regenerate extension/icons/
```

```
src/
  sidepanel.js   UI logic
  prompt.js      length/tone options, system prompt, FORMAT builder, gap parser
  claude.js      streaming call to the Claude API (official SDK)
  extract.js     PDF (pdf.js) and .docx (fflate) text extraction
extension/
  manifest.json  MV3 manifest
  sidepanel.html / sidepanel.css
  service-worker.js  toolbar click opens the panel, right-click menu
  build/         bundled output (committed)
  vendor/        pdf.js worker (committed)
```

## License

[MIT](LICENSE)
