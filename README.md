# OriginFill

> *"Never lose a job application form again."*

**OriginFill** is a free Chrome extension that fills job applications for you: name, contact details, address, work history, education, skills, links, your résumé and the usual screening questions, one click per application step. It appears by itself on about 30 job platforms, among them **Workday**, **Greenhouse**, **Lever**, **Ashby**, **SmartRecruiters**, **Workable**, **iCIMS**, **Taleo**, **SuccessFactors** and **Oracle Recruiting** (see [Supported job sites](#-supported-job-sites), including which ones have been tested), and on any other application form once you turn on **Use on every website**.

Typing the same details into every Workday application takes 20–30 minutes. With OriginFill each step takes a few seconds, and you only answer the questions that are actually different.

- ⚡ **One-click autofill.** A floating **⚡ Autofill** button appears on each application step.
- 🧩 **Understands Workday.** It handles Workday's dropdowns, search-as-you-type lists, month/year date boxes, and the "Add" buttons for each job, school and website.
- ➕ **Adds every job, school and skill.** Many forms take them one at a time. OriginFill puts in yours one after another, whether the site has an "Add another" button, a pop-up, a table or a page for each.
- 📄 **Uploads your résumé** automatically.
- 💬 **Common questions, answered once.** Disability, major illness, sponsorship, notice period, CTC, relocation and about 55 more: set each answer once and it's filled wherever a form asks for it, however it's worded. A question OriginFill isn't sure about is left to you.
- 🛡️ **Session-timeout recovery.** If a site logs you out or the page is lost, OriginFill offers to restore what you typed.
- 🔒 **Private.** Your data never leaves your browser; profiles are stored encrypted. No accounts, no servers, no tracking.
- ✋ **You stay in control.** OriginFill never clicks *Submit* or *Save and Continue*. You review every page.

---

## 🛠️ Install

OriginFill works in Chrome, Edge, Brave and other Chromium browsers (version 111 or newer).

1. Download this repository: **Code → Download ZIP** on GitHub (then unzip it), or
   ```bash
   git clone https://github.com/revanthchary04/Job-Auto-Filler-Extension.git
   ```
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and choose the folder that contains `manifest.json`.
5. Pin OriginFill: click the puzzle-piece icon in the toolbar → 📌 next to OriginFill.

The Settings page opens automatically after installing.

> If the Autofill button doesn't appear in a tab that was already open, reload that tab.

**Updating:** put the new files in the **same folder** (`git pull`, or unzip over the old files). Chrome ties your saved profile to that folder, so loading OriginFill from a new one starts empty; if you have to move it, use **Export** and **Import** in **Settings → Privacy & Data**. Chrome keeps running the old version until you click ↻ on OriginFill in `chrome://extensions`; the popup and Settings show a **Reload OriginFill** banner while an update is waiting. Then reload your job application tab.

## ✍️ Set up your profile (about 5 minutes, once)

In **Settings** (click the OriginFill icon → ⚙️):

| Section | What to add |
|---|---|
| **Personal Info** | Name (and, if you use them, middle name, preferred name and title), email, phone, phone type, phone country code (e.g. `+1`), address, country, LinkedIn, GitHub, websites |
| **Work Experience** | Each job, most recent first: company, title, location, start/end date (`12/2020`, `Dec 2020` or `21-12-2020`), "currently working here", and bullet points (become the role description) |
| **Education** | Most recent first: college / university (full name), degree / course (`B.Tech`, `Master's`), field of study / branch, start/end year, GPA (`8.6/10`) or percentage (`82%`) |
| **Resume** | Upload up to 3 PDFs or Word files; the one marked **Default** is uploaded |
| **Skills & Extras** | Skills (best ones first), languages you speak, certifications |
| **Application Answers** | "How did you hear about us?", "Previously worked here?", the **Common questions** (one tap each: disability, major illness, sponsorship, notice period, CTC, relocation…; work-permit questions can be answered for each country you apply in), and your own **Saved answers** |

Click **Save** in each section; Settings warns you before you leave one with unsaved changes. Use **Profiles** to keep separate versions (e.g. "Software Engineer" and "Data Analyst"), which you can duplicate and rename, and switch between them from the popup.

Write names as they appear on your documents: Workday matches dropdown options by text. OriginFill already understands common short forms, such as `USA` → *United States of America*, `CA` → *California* and `Master's` → *Master's Degree*.

**College or course not in a form's list?** OriginFill picks the list's **Other** / **Others** / **Not listed** choice, and if the form then shows a box such as "Enter your college name" or "Please specify", types the full name there. The same goes for "How did you hear about us?". These picks are marked **Review** so you can check them. Other questions, such as gender or country, never fall back to "Other".

## 🚀 Use it on Workday

1. Open a job on any `*.myworkdayjobs.com` / `*.myworkday.com` / `*.myworkdaysite.com` site and click **Apply → Apply Manually**.
2. Sign in or create your Workday account as usual. OriginFill doesn't touch passwords.
3. On each step (**My Information**, **My Experience**, **Application Questions**, …) click the **⚡ Autofill** button at the bottom-right of the page.
4. A summary appears:
   - **Filled**: done.
   - **Review**: filled with a close match (for example a dropdown option worded differently). Give it a quick look.
   - **Failed / Fill these yourself**: click an item to jump to the field.
5. Check the page, then click **Save and Continue** yourself.

On **My Experience**, OriginFill clicks **Add** once for each job, school and website in your profile, fills them in, and uploads your résumé. Running Autofill again never adds an entry twice.

**Boxes that already have a value:** ⚡ Autofill puts your profile's values in them (sites often misread a résumé). To keep what's there, turn off **Settings → Extension Settings → Replace values already in a field**. **Auto-fill each new page**, which is off until you turn it on, only ever fills empty boxes. Either way, the country code beside an empty phone box and the country of an empty address are set to yours, unless you picked them yourself: sites often start with their own.

You can also click the OriginFill toolbar icon and use **Auto-Fill This Page** or fill one section (Personal / Education / Work). On other job sites, open the popup and choose **Fill this page anyway**.

## 🌐 Supported job sites

The ⚡ button appears by itself on application forms on:

| | |
|---|---|
| **Big platforms** | Workday, Greenhouse, Lever, Ashby, SmartRecruiters, Workable, iCIMS, Taleo, SAP SuccessFactors, Oracle Recruiting (also on careers.oracle.com), Jobvite, Avature, Eightfold |
| **Smaller platforms** | BambooHR, Recruitee, Teamtailor, Personio, Breezy HR, JazzHR, Pinpoint, Rippling, Freshteam, Zoho Recruit |
| **India & campus** | Naukri, Indeed Apply, Internshala, Darwinbox, Keka, AMCAT, Yello |

**Everywhere else** (a company's own careers page, Google Forms, Microsoft Forms…): turn on **Settings → Extension Settings → Use on every website**. Chrome asks once for permission to read pages. A tiny check then looks for application forms (a résumé upload, or an email box with a name or phone box, on a page about jobs) and loads OriginFill only there. Without it, open the popup on such a page and choose **Fill this page anyway**.

It understands the widgets these sites use: plain fields and lists, searchable lists that load as you type (Select2, Chosen), type-ahead boxes, button dropdowns (MUI, Radix, Headless UI), Google-Forms-style option groups, Yes/No buttons, calendars that open in a pop-up, tick-box groups whose question sits above them, and form fields inside web components (SmartRecruiters). Forms without labels are read as well: tables with headings over the columns ("Company | Designation | From | To") or names down the side ("10th", "12th", "Graduation"), and names that are only text beside a box.

### Jobs, schools and skills, one at a time

Many forms have room for one job, school or skill, and only then for the next. OriginFill puts in all of yours, one after another, with whatever the form has for that: "Add another" or a **+**, a small form or pop-up with its own **Save**, a table with **Add row**, "Do you have another one? Yes / No", a tab or a page for each. This takes a few seconds per entry; pressing **Stop** ends it. Running Autofill again never adds an entry twice.

- **Room for one only, and only you can save it?** The report says which one went in and has a button for each of the others. Save it on the page and press ⚡ again for the next one.
- An entry that lacks something the form insists on stays open for you, and the report says what. If there isn't room for all of them, it names the ones left out.
- If the list holds a job or school that isn't in your profile, OriginFill adds nothing to it and says so, because it may be one of yours in other words.
- On **Oracle Recruiting** it also completes the entries Oracle read from your résumé. The optional list of licences and certificates is left to you.
- Tables about referees, family, projects and trainings are left to you.

### What has been tested

| | How |
|---|---|
| Greenhouse, Lever, Ashby, Workable, Teamtailor, Pinpoint, Recruitee, Personio, Breezy HR | About 100 real, open application forms, read-only: what OriginFill *would* fill in each field was checked, and nothing was typed or sent |
| Workday, Greenhouse, Lever, Yello, Oracle Recruiting, Zoho Recruit, AMCAT, and forms with modern widgets, tables, frames or awkward questions | Copies of the forms, filled by the real extension in a real browser |
| Oracle Recruiting, Zoho Recruit, AMCAT, Keka, Workable, Greenhouse, Breezy HR | Also one real form each, filled with made-up details in a browser cut off from the site: nothing was sent. Other companies' forms may ask for more |
| Jobvite | Only the first step of a real form |
| SmartRecruiters, iCIMS, Taleo, SuccessFactors, BambooHR and the other platforms above | Not tested on a real form yet; many need an account or keep automated browsers out. OriginFill reads them the way it reads any other form |

If something isn't filled, or filled wrongly, please [open an issue](https://github.com/revanthchary04/Job-Auto-Filler-Extension/issues) with the site and the question.

LinkedIn Easy Apply is left out on purpose: LinkedIn restricts accounts it thinks use automation tools. You can still use **Fill this page anyway** there at your own risk.

### Common questions

**Settings → Application Answers → Common questions** lists about 60 questions that most applications ask in one wording or another. Answer each once, or leave it on **Not set**. For example:

| Question | You pick | What gets filled |
|---|---|---|
| Do you have a disability, either visible or invisible? | No | "No", or "No, I do not have a disability and have not had one in the past" |
| Have you suffered from any major illness/surgery/accident? | No | "No" |
| Will you require visa sponsorship to work in India? | No | "No", on forms about jobs in that country |
| Notice period | `30 days` | typed, or the "30 days" option |
| Total years of experience | (blank) | worked out from your work history, e.g. "3-5 years" |

Country of residence, current location and similar questions come from your profile. Questions you haven't answered yet appear in the report after each fill with **one-tap answers**: tap *No* under "Do you have a disability?" and it's filled right away and remembered for every later application. Typed answers (notice period, preferred locations) get a small box.

**Work permits depend on the country.** Your answers for your own country aren't used when a form asks about another one ("Are you authorized to work in the United States?"). Under *Work eligibility* you can choose another country and answer for it too. When a form names no country, the answers for your own are used and marked **Review**.

**Office location preferences:** answer *Preferred work locations, in order* once (e.g. `Hyderabad, Bengaluru, Pune`). "First Preference" gets the first city, "Second Preference" the second, "Additional Preferences" the rest.

**Your current job or an earlier one?** "Previous employer" gets the job before the one you have, "UG college" and "PG college" the school of that degree, and a box that asks for a percentage stays empty when your profile has a CGPA (the report says so).

### What OriginFill leaves for you

Questions where a wrong answer could hurt you are **never answered unless you've set an answer** in Common questions or Saved answers:

- work authorization and visa sponsorship
- gender, race, veteran and disability status
- salary
- background checks
- open-ended essay questions ("What interests you about this role?")
- terms-and-conditions checkboxes
- your signature: a name typed under "E-signature" signs what stands above it

They're listed under **Fill these yourself** after each fill. Questions that only mention something in your profile ("What tools do you use in your current role?") or are about somebody else ("Does your spouse need a visa?") are left to you as well.

For a question that isn't in the common list, add it under **Saved answers**: a few words from the question plus your answer (e.g. `reason for leaving` → `Career growth`). It's used when all of its words appear in the question.

### Session timeouts

Many sites log you out after a while. OriginFill keeps an encrypted copy, in your browser, of what you type into an application: text, dropdowns and tick boxes. After signing back in, the Autofill panel (or the popup) offers **Restore your answers?**. Files have to be attached again, and lists drawn by the site may have to be filled again with ⚡. Passwords, card numbers and ID numbers (Aadhaar, PAN, SSN, passport…) are never kept, and copies older than a day are deleted. **Settings → Extension Settings → Session recovery** turns it off.

## 🔒 Privacy & permissions

- Everything is stored locally in your browser (`chrome.storage` and IndexedDB). Profiles and answers are encrypted with AES-256-GCM; résumé files are stored as they are. OriginFill has no servers and sends nothing anywhere.
- **Settings → Privacy & Data** lets you export, import or delete everything. An exported file isn't encrypted, so keep it somewhere safe.
- Permissions:
  - **Read and change data on the job platforms listed above**: to find and fill application forms there.
  - **Read and change data on all websites**: only if you turn on *Use on every website*; turning it off gives the permission back.
  - **activeTab + scripting**: to fill a form on another site, only when you click *Fill this page anyway*.
  - **storage**: your profile and settings.
  - **notifications**: "Session expired" alerts (can be turned off in Settings).

## 🧯 Troubleshooting

| Problem | Fix |
|---|---|
| Fixes don't seem to apply | Chrome is still running the old version. Open the popup or Settings and click **Reload OriginFill** (or ↻ in `chrome://extensions`), then reload the job page. The version under the OriginFill name in Settings should match the folder's `manifest.json`. |
| "OriginFill was updated" on a page | The tab still runs the old version, which can't fill any more. Reload the page to use the new one. |
| No Autofill button | Reload the page (tabs opened before installing don't have OriginFill yet). The button only shows on application steps, not job listings, sign-in or Review. Check **Settings → Extension Settings → Show the Autofill button**. |
| A dropdown wasn't filled | The report says which option it looked for. Change the value in your profile to match Workday's wording, then click Autofill again. |
| A work date wasn't filled | In **Settings → Work Experience**, the line under each date says how it will be read ("Read as: December 2020"). Use a form like `12/2020`, `Dec 2020` or `21-12-2020`. |
| Résumé not uploaded | Check **Settings → Resume** lists a résumé for the profile you're using (the report says "No résumé saved" otherwise). On Workday's "Autofill with Resume" step, click **⚡ Upload my résumé**. |
| A question wasn't answered | If the report says "Answer … once in Settings → Common Questions", set it there. Otherwise add it under Saved answers. |
| "Nothing filled" on another site | OriginFill didn't recognise that site's fields. Turn on **Debug logging**, try again, and open an issue with the `[OriginFill]` console lines and the site's address. |
| A field was filled wrongly | Fix it by hand, and please [open an issue](https://github.com/revanthchary04/Job-Auto-Filler-Extension/issues) with the field label and the company's Workday URL. |
| Need details for a bug report | Click **Copy details** in the report (it appears when a field fails; it copies how the fields are built, never your values). For more, turn on **Settings → Extension Settings → Debug logging**, retry, and copy the `[OriginFill]` lines from the page's DevTools console (F12). |
| "Month of Graduation" left empty | Write your End Year with its month in **Settings → Education**, e.g. `05/2026`. |
| A percentage box left empty | Your profile has a CGPA for that school. Write the percentage (`82%`) as its GPA in **Settings → Education**, or fill the box yourself. |

---

## 👩‍💻 Development

```
├── manifest.json              # Manifest V3 configuration
├── background/
│   └── service-worker.js      # Injection, profile decryption, résumés, badge, notifications
├── content/                   # Runs on job sites (isolated world)
│   ├── init.js                # Entry point: wiring, messages, in-page panel
│   ├── detector.js            # Which portal / which Workday step
│   ├── filler.js              # Fill engine: passes, retries, saved answers, report, snapshots
│   ├── observer.js            # Follows SPA step changes
│   ├── session-guard.js       # Timeout detection & recovery snapshots
│   ├── panel.js               # Floating ⚡ Autofill button (shadow DOM)
│   ├── sniffer.js             # "Use on every website": finds application forms, loads OriginFill there
│   └── portals/
│       ├── workday.js         # Workday fields & widgets (dropdowns, prompts, dates, Add buttons, upload)
│       ├── generic.js         # Every other site: native fields, option groups, buttons, shadow DOM
│       ├── tables.js          # Their boxes in tables, and names that are only text beside a box
│       ├── lists.js           # Their dropdowns: Select2/Chosen, type-ahead boxes, button dropdowns
│       ├── tags.js            # Boxes that take several skills, each as a tag
│       ├── calendar.js        # Dates picked in a pop-up calendar
│       ├── entries.js         # Jobs, schools and skills added one at a time, however a form does it
│       ├── turns.js           # Forms with room for one: which of yours went in, which is next
│       └── oracle.js          # Oracle Recruiting's own lists of jobs, schools and skills
├── utils/
│   ├── dom-actions.js         # Event simulation & native control fillers
│   ├── field-mapper.js        # Label → field type rules, profile values, aliases, dates, saved answers
│   ├── faq.js                 # Common questions: patterns, answer wordings, derived answers
│   ├── questions.js           # How a question is put: what it wants, yes/no, turned around, which country
│   ├── fuzzy-match.js         # Option matching
│   ├── formats.js             # Dates, amounts, phone numbers and grades the way a box wants them
│   ├── address.js             # Which pages belong to the same application
│   ├── constants.js · logger.js
├── storage/                   # Encrypted profiles, settings, résumés, answers to restore (extension pages + worker only)
├── popup/ · settings/         # UI
├── tests/                     # Jest unit tests + tests/e2e (real browser; one file per topic in tests/e2e/parts)
└── scripts/
    ├── package.js             # Builds dist/originfill-<version>.zip
    └── probe-live.js          # Read-only dry run on live application forms (npm run probe)
```

```bash
npm install
npm test               # unit tests (Jest + jsdom)
npx playwright install chromium
npm run test:e2e       # loads the extension in Chromium and fills copies of real forms
npm run test:e2e -- tricky frames                # only some parts
npm run probe          # dry run on live application forms (Greenhouse, Lever, Ashby, Workable, …), read-only
npm run probe -- lever https://example.com/apply # one platform, or any form by its address
npm run package        # dist/originfill-<version>.zip for the Chrome Web Store
```

`npm run probe` finds one open job per platform through the platforms' public job APIs, opens its application form and asks OriginFill what it *would* fill in each field. It types, clicks, uploads and submits nothing. Use it to check coverage after a site changes its form.

The end-to-end tests (`tests/e2e`) run in 33 parts, several at a time, each in its own browser. They serve copies of application forms on the platforms' own hostnames and drive the real extension through them. The largest is a React mock of Workday's apply flow, which copies Workday's markup and widget behaviour: `formField-*` wrappers, popup listboxes, prompts that search on Enter, keyboard-only date boxes and "Add" sections. Others cover Greenhouse, Lever, Yello, forms inside frames, session recovery, automatic filling, the popup and Settings. Branded Google Chrome ignores `--load-extension`, so use Playwright's Chromium (or set `CHROME_PATH`). Add `HEADED=1` to watch and `DEBUG=1` for logs.

---

## 📜 License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).  
Authored by **RevanthChary04** and **SaikrishnaMangalaprthi**.
