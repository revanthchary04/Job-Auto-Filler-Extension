/**
 * Mock of Greenhouse's current job boards (job-boards.greenhouse.io): React with the real
 * react-select, in the markup Greenhouse renders around it. What was picked is kept in
 * window.__picked, the way the page would submit it.
 */
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import Select from 'react-select';
import AsyncSelect from 'react-select/async';

const picked = (window.__picked = {});
const toOptions = (labels) => labels.map((label, i) => ({ label, value: String(1000 + i) }));
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function Field({ id, label, required, children }) {
  return (
    <div className="field-wrapper">
      <div className="select">
        <div className="select__container">
          <label id={`${id}-label`} htmlFor={id} className="label select__label">
            {label}{required && <span aria-hidden="true">*</span>}
          </label>
          {children}
        </div>
      </div>
    </div>
  );
}

/** A drop-down: a fixed list, one that searches as you type (`load`), or a multi-select. */
function Dropdown({ id, label, options, load, multi, required, onPick, placeholder = 'Select...', menuPortal, shows, pickOnly }) {
  const [value, setValue] = useState(multi ? [] : null);
  const props = {
    inputId: id,
    instanceId: id,
    'aria-labelledby': `${id}-label`,
    classNamePrefix: 'select',
    className: 'select-shell',
    placeholder,
    required,
    value,
    isMulti: multi,
    isSearchable: !pickOnly,
    menuPortalTarget: menuPortal ? document.body : undefined,
    formatOptionLabel: shows ? (option, { context }) => (context === 'value' ? shows(option.label) : option.label) : undefined,
    onChange: (next) => {
      setValue(next);
      picked[id] = multi ? next.map(o => o.label) : (next ? next.label : null);
      if (onPick) onPick(next);
    }
  };
  return (
    <Field id={id} label={label} required={required}>
      {load ? <AsyncSelect {...props} loadOptions={load} /> : <Select {...props} options={toOptions(options)} />}
    </Field>
  );
}

function Text({ id, label, type = 'text', required }) {
  const [value, setValue] = useState('');
  return (
    <div className="field-wrapper">
      <div className="text-input-wrapper">
        <div className="input-wrapper">
          <label id={`${id}-label`} htmlFor={id} className="label text-input__label">{label}{required && <span aria-hidden="true">*</span>}</label>
          <input id={id} className="input input__single-line" aria-label={label} aria-required={required ? 'true' : 'false'} type={type} value={value}
            onChange={(e) => { setValue(e.target.value); picked[id] = e.target.value; }} />
        </div>
      </div>
    </div>
  );
}

const SCHOOLS = ['Austin College', 'Jawaharlal Nehru Technological University', 'Osmania University', 'Other', 'Stanford Online High School',
  'Stanford University', 'University of Texas - Austin'];
const CITIES = ['Austin, Indiana, United States', 'Austin, Manitoba, Canada', 'Austin, Texas, United States', 'Austinburg, Ohio, United States'];
const DEGREES = ['High School', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Master of Business Administration (M.B.A.)',
  'Juris Doctor (J.D.)', 'Doctor of Philosophy (Ph.D.)', "Engineer's Degree", 'Other'];
const DISCIPLINES = ['Accounting', 'Biology', 'Computer Engineering', 'Computer Science', 'Economics', 'Mathematics', 'Other'];
const DIAL_CODES = ['Afghanistan +93', 'Canada +1', 'India +91', 'United Kingdom +44', 'United States +1', 'United States Minor Outlying Islands +1'];
const COUNTRIES = ['Afghanistan', 'Canada', 'India', 'United Arab Emirates', 'United Kingdom', 'United States', 'United States Minor Outlying Islands'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** One job, in the block Greenhouse draws without a heading. */
function Employment({ n }) {
  const [current, setCurrent] = useState(false);
  return (
    <div className="employment-form">
      <Text id={`company-name-${n}`} label="Company name" />
      <Text id={`title-${n}`} label="Title" />
      <div className="date-row">
        <Dropdown id={`start-date-month-${n}`} label="Start date month" options={MONTHS} />
        <Text id={`start-date-year-${n}`} label="Start date year" type="number" />
        <Dropdown id={`end-date-month-${n}`} label="End date month" options={MONTHS} />
        <Text id={`end-date-year-${n}`} label="End date year" type="number" />
        <div className="checkbox" id={`current-role-${n}`}>
          <div className="checkbox__wrapper">
            <div className="checkbox__input"><input type="checkbox" id={`current-role-${n}_1`} name={`current-role-${n}`} checked={current}
              onChange={(e) => { setCurrent(e.target.checked); picked[`current-role-${n}`] = e.target.checked; }} /></div>
            <label htmlFor={`current-role-${n}_1`}>Current role</label>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Searches on the server: nothing to show until something was typed. */
const search = (list, { delay = 400, empty = [] } = {}) => async (text) => {
  await wait(delay);
  const q = text.trim().toLowerCase();
  return toOptions(q ? list.filter(l => l.toLowerCase().includes(q)) : empty);
};

function App() {
  const [hispanic, setHispanic] = useState(null);
  return (
    <form id="application-form" onSubmit={e => e.preventDefault()}>
      <h2>Apply for this job</h2>
      <Text id="first_name" label="First Name" required />
      <Text id="last_name" label="Last Name" required />
      <Text id="email" label="Email" required />
      <fieldset className="phone-input">
        <legend className="visually-hidden">Phone</legend>
        <div className="phone-input__country"><Dropdown id="phone_country" label="Country" options={DIAL_CODES} required shows={label => label.match(/\+\d+/)[0]} /></div>
        <div className="phone-input__phone"><Text id="phone" label="Phone" type="tel" required /></div>
      </fieldset>
      <Dropdown id="country" label="Country" options={COUNTRIES} required />
      <Dropdown id="candidate-location" label="Location (City)" load={search(CITIES)} required placeholder="" />

      <div className="employment--container"><Employment n={0} /><Employment n={1} /></div>

      <h3>Education</h3>
      <Dropdown id="school--0" label="School" load={search(SCHOOLS, { empty: SCHOOLS.slice(0, 3) })} />
      <Dropdown id="degree--0" label="Degree" options={DEGREES} />
      <Dropdown id="discipline--0" label="Discipline" options={DISCIPLINES} menuPortal />

      <h3>Questions</h3>
      <Dropdown id="question_1" label="Are you legally authorized to work in the United States?" options={['Yes', 'No']} required />
      <Dropdown id="question_2" label="Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?" options={['Yes', 'No']} required />
      <Dropdown id="question_3" label="What is your notice period?" options={['Immediately', '2 weeks', '1 month', '2 months', '3 months or more']} />
      <Dropdown id="question_4" label="Which programming languages do you know?" options={['C++', 'CSS ML', 'Java', 'JavaScript', 'Python', 'SQL']} multi />
      <Dropdown id="question_5" label="How did you hear about this job?" options={['Careers page', 'Employee referral', 'LinkedIn Jobs', 'Other']} />
      <Dropdown id="question_6" label="What is your favourite animal?" options={['Cat', 'Dog']} required />

      <h3>Voluntary Self-Identification</h3>
      <Dropdown id="pronouns" label="Pronouns" options={['He/him', 'She/her', 'They/them']} pickOnly />
      <Dropdown id="age" label="Age bracket" options={['18-24', '25-34']} pickOnly required />
      <Dropdown id="gender" label="Gender" options={['Male', 'Female', 'Decline To Self Identify']} />
      <Dropdown id="hispanic_ethnicity" label="Are you Hispanic/Latino?" options={['Yes', 'No', 'Decline To Self Identify']} onPick={o => setHispanic(o && o.label)} />
      {hispanic === 'No' && (
        <Dropdown id="race" label="Please identify your race" options={['American Indian or Alaska Native', 'Asian', 'Black or African American', 'White', 'Two or More Races', 'Decline To Self Identify']} />
      )}
      <Dropdown id="veteran_status" label="Veteran Status" options={['I am not a protected veteran', 'I identify as one or more of the classifications of a protected veteran', "I don't wish to answer"]} />
      <Dropdown id="disability_status" label="Disability Status" options={['Yes, I have a disability, or have had one in the past', 'No, I do not have a disability and have not had one in the past', 'I do not want to answer']} />
      <button type="submit">Submit application</button>
    </form>
  );
}

createRoot(document.getElementById('root')).render(<App />);
