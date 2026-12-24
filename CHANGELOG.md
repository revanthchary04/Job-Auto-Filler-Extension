# Changelog

## 1.6.0

This version is about not giving wrong answers. OriginFill now works out what a question asks before it answers, and leaves the ones it isn't sure about to you. The examples under "Fixed" are mistakes 1.5.0 really made.

### Fixed: wrong answers
- **Questions put the other way round.** "Have you ever failed a background check?", "Are you unable to work shifts?" and "Are you unwilling to relocate?" got the "Yes" meant for the plain question.
- **Work permits in another country.** "Are you authorized to work in the United States?" got your answer for India. You can now answer for each country you apply in (Settings → Common questions → *Work eligibility*).
- **Questions that only mention something.** "Which company do you admire?" got your employer, "What skills do you look for in a manager?" your skill list, and "What disability services have you provided?" your answer about yourself. These are left to you now. "Which website did you see this job on?" got your own website; it now gets your answer to "How did you hear about us?".
- **Somebody else's details.** Your phone number went into "Father's mobile" and "Emergency contact", your e-mail address into a reference's, and your own answer into "Is your spouse willing to relocate?".
- **Boxes meant for something else.** Your phone number was typed into Aadhaar and PIN code boxes, your résumé was uploaded as a marksheet and as a cover letter, and boxes hidden to catch robots were filled in. Country switches, job alerts and search boxes of the site itself are left alone too, and boxes the form had already ticked stay ticked.
- **The right job and school.** "Previous employer" got your current one, and "UG college" the college of your latest degree. A job that has ended isn't passed off as your current one without a warning.
- **The right city.** Austin, Texas could become Austin in Canada when a list searches as you type. City lists and address suggestions are now matched with your state and country.
- **Dates.** A date of birth like 05/08/2000 was read month first in India. Lists such as "May 2026 / December 2026", "2025 or earlier" and "Class of 2026" are understood, and when your profile has only the year, OriginFill doesn't guess the month.
- **Units.** Notice period, pay and grades are written the way the box asks for: "Notice period (in days)" gets `30`, "CTC in lakhs" `12.5`, and a CGPA of `8.6/10` is no longer typed as `10`. An hourly rate isn't filled with your yearly pay, nor a percentage box with your CGPA.
- **Reported as filled, but empty.** Some lists on Greenhouse forms were counted as filled although nothing was picked. Every pick is now checked afterwards.

### Fills more
- **Lists that open as you type** (react-select on Greenhouse, Lever's location search): opened, searched and picked like a person would.
- **Forms inside a frame** on a company's own page: the ⚡ button stays on screen while you scroll.
- **Labels in any order.** "Phone (Work)" is understood as a work phone and left alone, "CTC (Expected)" and "Percentage (12th)" are answered, and "Company (previous)" gets the right job.
- **Hybrid and office questions**, also when the question only points back: "This role is hybrid, two days a week in the office. Are you able to commit to that?"
- One "Address" box gets the whole address; "Current address (Country)" gets just that part.
- Percentage boxes ("Graduation percentage") when your profile has a percentage; "Top 5 skills" gets five of them.
- **Languages spoken** and **Certifications** from Settings → Skills & Extras are now used. They were saved before, but never filled in.
- New common questions: may we contact your current employer, and your previous ones.
- Many more wordings, collected from about 100 real application forms.

### Automatic filling and recovery
- **Auto-fill each new page** only fills empty boxes, stops when you start typing, waits until you look at the page, and leaves sign-in pages, job searches and address books alone. Before, it could replace what was already in a box.
- **Session recovery** is new inside: it keeps an encrypted copy for each application instead of a single unencrypted one. It never keeps passwords, card numbers, one-time codes or ID numbers (Aadhaar, PAN, SSN, passport). Copies are deleted once the application is sent, or after a day.
- After an update, a page that was already open says "OriginFill was updated" and asks you to reload it.
- A page can't press OriginFill's buttons, read its panel or hide it.

### Settings
- Warns before unsaved changes are lost, and never overwrites answers you gave on a job page in the meantime.
- Middle name, preferred name and title; profiles can be renamed.
- Import checks the file first; a backup without any profiles in it used to wipe yours. If saved profiles can't be opened, Settings says so and offers to import a backup, instead of quietly starting over.

### Tested
- 1,329 unit tests, and 361 checks in a real browser, where the real extension fills copies of application forms.
- About 100 real application forms on Greenhouse, Lever, Ashby, Workable, Teamtailor, Pinpoint, Recruitee, Personio and Breezy HR were read without typing or sending anything. Which platforms haven't been tested on a real form is now listed in the README.

## 1.5.0

### Runs on every job platform
- The ⚡ button now appears by itself on about 30 job platforms: Workday, Greenhouse, Lever, Ashby, SmartRecruiters, Workable, iCIMS, Taleo, SAP SuccessFactors, Oracle Recruiting, Jobvite, Avature, Eightfold, BambooHR, Recruitee, Teamtailor, Personio, Breezy HR, JazzHR, Pinpoint, Rippling, Freshteam, Zoho Recruit, Naukri, Indeed Apply, Internshala, Darwinbox, Keka and Yello. The popup names the platform.
- New **Use on every website** setting for company career pages and other forms (Google Forms, Microsoft Forms…). Chrome asks for permission once. A small check finds application forms and loads OriginFill only there.
- The ⚡ button only appears on application forms, not on job searches or newsletter boxes.

### Understands more kinds of forms
- Fields inside web components (shadow DOM), as on SmartRecruiters.
- Google-Forms-style option groups (ARIA radio buttons and tick boxes), including ones drawn over hidden radio buttons (Workable).
- Yes / No button pairs (Ashby and others).
- Button dropdowns (MUI, Radix, Headless UI) and read-only dropdown inputs (Workable).
- Tick boxes that answer one question are treated as one question (Lever's pronouns), and radio buttons and tick boxes find their question when it sits above them (Ashby's Gender).
- Labels skip hidden text (error messages, "No location found") and the ✱ required marker.
- Upload boxes that make the site read your résumé and rewrite the form ("Autofill from resume") are left alone; certificates, photos and ID proofs never get your résumé.

### More questions answered
- **Where are you currently located?** and similar get "City, State, Country"; location type-aheads are searched by city.
- New common questions: pronouns, cover letter, professional summary, driving licence, security clearance, drug test, remote / hybrid / on-site, working US/UK hours, time zone, English level, languages, reason for change, comfort with the salary range, date of birth, marital status, father's name, and for Indian forms 10th / 12th percentage and passing year, backlogs, education gap and "currently serving notice?".
- **"Do you have experience with React?"** is answered Yes when React is in your skills (the exact skill: React Native doesn't count).
- "Can you confirm everything is true?" uses your Agreements answer; "Which of our offices…?" uses your preferred locations.

### Tested on live forms
- New `npm run probe`: a read-only dry run on live application forms. Before → after these changes: Lever 9 → 12 fields filled, Ashby 11 → 12, Greenhouse 15 → 16, Workable 11 (new); what's left are essays and one-off questions.

## 1.4.1

### Fixed
- **Skills picked the wrong entry** ("CSS" became "CSS ML"). Skills now have to be the same name. Different ways of writing it still count: "Cascading Style Sheets (CSS)", "CSS3", "Java (Programming Language)", "JS" for JavaScript, "K8s" for Kubernetes. A skill that only shares a word ("CSS ML", "React Native", "JavaScript" for Java) is left out and listed in the report instead.
- **Education picked look-alike colleges and subjects.** A college now has to contain every real word of your college's name: "Vaagdevi College of Engineering" is not "Vaageshwari College of Engineering", and "Vasavi College of Pharmacy" is not "Vasavi College of Engineering".
  - Short forms and acronyms still match: "Engg" = Engineering, "IIT" = Indian Institute of Technology, "CSE" = Computer Science and Engineering. The town after a comma is optional.
  - Subjects may drop "Engineering" ("Computer Science" = "Computer Science and Engineering"), but "Computer Engineering" is not "Computer Science".
  - When nothing matches, the "Other" / "Not listed" choice is used instead of a wrong college.
- Workday search lists also search a college or subject by its distinctive word ("Vaageshwari") when the full name finds nothing, for lists that spell it differently.

## 1.4.0

### Fixed (EY / Yello and other Select2 forms)
- **Lists that load their options as you type** (Select2 and Chosen, used by Yello, EY and many campus forms) now work. OriginFill opens the list, types into its search box and picks the result. Before, it only looked at the empty list underneath, so even "India" failed with "No option matches". Affected University/School, Country/Region of Residence, majors and similar lists.
  - Country lists are searched by full name ("USA" → "United States of America").
  - A college is also searched by its distinctive word ("Vaageshwari"), in case the list spells the rest differently.
  - Results still loading ("Searching…") or left over from the previous search aren't mistaken for the answer.
- **Month of Graduation** gets the month (write the end as `05/2026` in Settings → Education). **Year of Graduation** now uses your most recent degree; it used to take the year of your second degree. "Year of passing" and "Passed out year" are recognised too.
- **Office Location (City) First / Second Preference** is no longer filled with your home city twice. It now uses Common Questions → *Preferred work locations, in order* (e.g. `Hyderabad, Bengaluru, Pune`): first preference = first city, second = second, "additional" = the rest. Until you answer it, your own city is suggested as the first choice, marked Review.
- Degrees: B.Tech, B.E., M.Tech, MCA, BCA, B.Com, BBA, Diploma, Intermediate/12th and SSC/10th are recognised, as are the words lists use for them ("Post Graduation", "UG", "B.Tech/B.E."). "Master's" also matches "Post Graduation"/"PG". B.Ed is no longer mistaken for B.E.
- "How did you hear about this opportunity?" with nothing in your profile now says where to set it once.

### New
- **Answer common questions right in the report.** Questions you haven't answered yet ("Do you have a disability?", "Willing to work in shifts?", notice period…) now show one-tap answers in the report, or a box for a typed answer. Your answer fills the question at once and is saved for every later application. You can still change it in Settings → Common Questions.
- A guessed answer the form doesn't offer (your home city as "First Preference" when it isn't one of the offices) is asked about instead of being reported as failed.
- **Copy details** button in the report when a field fails. It copies how those fields are built: tag names and structure only, never your answers or other values. Paste it into a bug report so the site can be supported.
- Settings: Indian degrees in the degree suggestions, and End Year accepts a month (`05/2026`) with a "Read as: May 2026" hint.

## 1.3.0

### New
- **College or course not in the list → "Other".** When a form's list doesn't have your college, degree/course, branch or referral source, OriginFill picks its **Other** / **Others** / **Not listed** / **Not found** choice instead of failing. The same goes for Workday search lists: if your college finds nothing, it searches "Other", then "Not Listed".
- **…then types the real name.** Many forms show a box after "Other" ("Enter your college name", "Please specify"). OriginFill types your college or course there and lists it in the report.
- These "Other" picks are marked **Review**. Questions such as gender, country or skills never fall back to "Other".
- Boxes such as "Other college name" or "College name (if not listed)" are left empty unless "Other" was picked.
- Labels used by campus forms are recognised: **Course** (degree), **Branch** and **Stream** (field of study), **College Name**.
- Settings → Education now says **College / University**, **Degree / Course** and **Field of Study / Branch**.

### Design
- New app icon: a glass robot chat bubble. Sharpened at toolbar sizes so it reads on light and dark toolbars.

## 1.2.1

### Fixed
- Work dates written day-first (`21-12-2020`, `21/12/2020`) were not read, so Workday's From/To stayed empty. Day-first dates are now read. A date that could be either way round (`05-06-2022`) follows your country: day-first everywhere except the US and a few others.
- Workday skills that still weren't picked:
  - Some Workday sites ignore clicks made by scripts. When a click doesn't take, the result is now picked with the keyboard (↓ to the result, then Enter or Space). Later skills go straight to whichever method worked.
  - Workday shows the previous search's results while a new search runs, so the old list could be read as the answer. Only a fresh list counts now.
  - An open list is closed before the next search. Pressing Enter on an open list ticks its highlighted row instead of searching.
  - An already-ticked result is never clicked again (that would untick it).
- Workday dates are checked against Workday's own state (`aria-valuenow`), not just the text in the box, so "The field From is required" can't follow a fill that only looked right.

### New
- **Reload OriginFill** banner in the popup and Settings. It appears when the files in the folder are newer than what Chrome is running, which happens after updating an unpacked install without clicking ↻.
- Settings → Work Experience shows how each date will be read ("Read as: 21 December 2020"), or flags a date it can't read.

## 1.2.0

### Common questions — answer once
- New **Settings → Application Answers → Common questions**: about 30 screening questions with one-tap answers (or a text box), grouped by topic. Topics: work eligibility, preferences, experience and pay, background, health and self-identification, and agreements.
  - Examples: disability, major illness/surgery/accident, sponsorship, notice period, current and expected CTC, relocation.
- Answers fill dropdowns, radio buttons, text boxes and tick-one checkbox groups, in whatever wording the form uses ("No" → "No, I do not have a disability and have not had one in the past").
- Years of experience is worked out from your work history and picks range options ("4" → "3-5 years").
- Questions you haven't answered yet are listed after each fill with the exact setting to answer once.
- Workday's disability self-identification form gets your name and today's date.

### Fixed
- Workday Work Experience / Education entries stayed empty ("No value in your profile"). Workday numbers entries with an internal counter (`workExperience-26`), which was read as the job's position. Positions now come from the visible heading ("Work Experience 1") or page order.
- Skills and other search lists failed with "Could not select …". The click went to the result's row, but Workday's handler is on the option itself. Now the option is clicked first, then its checkbox, then the row.
- Skills Workday doesn't list no longer wait 5 seconds each: "No Items" is detected at once, and after two refused selections the rest are skipped. A slow fill went from about 60 seconds to a few seconds.
- The report says why a work or education field is empty: no work experience in your profile, fewer jobs than entries, or a value missing for that job.
- Questions written as plain text instead of a `<label>` (common on Workday's Application Questions page) were not read. For example, "Country/Region of Residence" was never filled. Question text is now read from rich text, `aria-labelledby` and the text just before a field.
- Long questions are matched on their first clause ("Country/Region of Residence – please select…").
- Résumé:
  - The Autofill button now also appears on Workday's "Autofill with Resume" upload step, as **Upload my résumé**.
  - Uploads are confirmed by what Workday shows in the upload area, using the markup of Workday's live upload widget.
- Your own answers are no longer flagged "Check".
- No "Restore your answers?" offer when the page already holds the saved values.

### Yello and other sites
- Fields whose label isn't linked to the input (Yello, Rails/Bootstrap and table layouts) are recognised. Before, these forms got "Nothing filled".
- Phone fields with a country-flag picker (intl-tel-input): the right country is chosen (from your phone country code, the number or your country) and the national number typed.
- Select2 / Chosen dropdowns (a styled box over a hidden list) are filled.
- "Preferred First Name" is filled with your first name.
- The ⚡ button now appears automatically on `*.yello.co`.
- When nothing on a page is recognised, the report says so and how to report the site.

### Design
- New Liquid Glass look for the in-page panel, popup and Settings, in light and dark mode:
  - translucent blurred glass over a soft colour mesh, with light edge highlights
  - capsule buttons, iOS-style switches and segmented controls
- Respects reduced motion and reduced transparency.
- Now needs Chrome 111 or newer.

## 1.1.0

### Workday autofill
- Rewrote the Workday adapter for the current Workday markup (`formField-*` wrappers) while still supporting older tenants.
- Fills Workday's widgets the way a person would:
  - button dropdowns: Country, State, Phone Device Type, Degree…
  - searchable prompts: How did you hear about us, School, Field of Study, Skills, Country Phone Code
  - month/year date boxes
  - checkboxes and radio buttons
- Clicks **Add** for each job, school and website in your profile, then fills each entry.
- Fills the address fields again when picking a Country rebuilds them.
- Résumé upload works: résumés are read from the extension's storage. Before, the content script looked in the job site's storage and never found them.
- Running Autofill again only fills what's missing. It no longer adds duplicate entries or uploads the résumé twice.

### New
- Floating **⚡ Autofill** button on application steps with progress and a clickable report. It moves out of the way of "Save and Continue".
- **Application Answers**: "How did you hear about us?", "Previously worked here?" and saved answers for screening questions.
- Phone device type, phone country code and address line 2 in the profile.
- Default résumé selection.
- Debug-logging switch for bug reports.
- `npm run test:e2e`: real-browser test against a mock Workday app.
- `npm run package`: builds a store-ready zip.

### Fixed
- Field detection used substring matching: "Tell us…" was read as a phone field, "Ethnicity" as a city and "Role Description" as a job title. All rules now match whole words, and use the section (work vs. education) where it matters.
- "Session Expired" no longer appears on Workday's normal sign-in step.
- Session snapshots no longer capture passwords, files or payment fields.
- The popup no longer replaces the fill buttons with a "Session Recovered" screen on almost every open. Restoring is offered only when the page is empty and the saved data matches it.
- Restoring now finds fields by label, because Workday ids change on every load.
- Textareas no longer throw when filled.
- Values containing quotes no longer break settings forms.
- Adding a job or school no longer discards unsaved edits.
- Profiles are decrypted in the background worker; job sites never receive the encryption key.
- Removed the `tabs` and `alarms` permissions.
