import { Heading, Page, Panel } from '../components/ui'

const FAQ = [
  ['Which files work?', 'CSV (comma, semicolon, tab or pipe separated) and XLSX, up to 25 MB. For Excel files the first sheet is used and its first row must be the column headers.'],
  ['How are columns recognised?', 'Headers like "Email", "E-mail", "Mobile No." or "Job Title" are matched automatically. Columns that are not recognised are kept and just tidied (extra spaces removed).'],
  ['Why did a row fail?', 'A row needs review when its email or phone number cannot be repaired, when it is empty, or when it repeats the email or phone of an earlier row. Open the row to see exactly why.'],
  ['What does Retry do?', 'Retry runs only the rows that failed, so rows that were already clean are never touched twice.'],
  ['Is my data safe from spreadsheet formulas?', 'Yes. Exported cells that start with =, @ or a stray + or - are escaped so Excel never runs them.'],
  ['What is the difference between "smart fields" and AI?', 'Smart fields use fixed rules (instant, offline). AI uses Gemini, which understands unusual company names and job titles. If Gemini is unavailable, the rules are used and the job page says so.'],
]

export default function Help() {
  return (
    <Page className="max-w-3xl">
      <Heading title="Help" sub="Short answers to the questions that come up most." />
      <Panel><div className="divide-y divide-line">{FAQ.map(([q, a]) => <details key={q} className="group px-5 py-4"><summary className="cursor-pointer font-medium marker:text-faint">{q}</summary><p className="mt-2 text-sm leading-relaxed text-muted">{a}</p></details>)}</div></Panel>
    </Page>
  )
}
