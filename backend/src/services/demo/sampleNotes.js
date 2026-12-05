// Sample notes for demo accounts ("Try the demo"). Written by hand in the same shape the
// pipeline produces, so a visitor sees every feature without uploading anything and
// without any speech-to-text or AI calls. No `timings`: they aren't real jobs, so they
// stay out of the benchmark.

// "1:04:05" -> 3845
function seconds(time) {
  return time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
}

// [["0:00", "text", "Speaker 1"?], ...] -> transcript segments; each one ends where the
// next starts, the last one at the end of the recording
function timeline(duration, lines) {
  return lines.map(([start, text, speaker], i) => ({
    start: seconds(start),
    end: i + 1 < lines.length ? seconds(lines[i + 1][0]) : duration,
    text,
    ...(speaker && { speaker }),
  }));
}

function transcript(segments) {
  return {
    text: segments.map((s) => s.text).join(" "),
    language: "en",
    source: "speech-to-text",
    segments,
  };
}

const DAY = 24;

const lecture = {
  ageHours: 2 * DAY,
  title: "DBMS Lecture 7: Joins, Keys and Normalisation",
  sourceType: "audio",
  duration: seconds("1:04:05"),
  tags: ["dbms"],
  transcript: transcript(
    timeline(seconds("1:04:05"), [
      ["0:00", "Good morning everyone. Today we finish relational queries with joins, and then move on to keys, functional dependencies and normalisation."],
      ["0:42", "We'll use two tables all lecture: Students, with student id, name and department id, and Departments, with department id and department name."],
      ["2:10", "A join combines rows from two tables using a condition. The most common one is the inner join: keep only the pairs of rows where the condition is true."],
      ["4:05", "So Students inner join Departments on department id gives one row per student who has a matching department. A student with no department simply disappears from the result."],
      ["6:30", "If you want to keep those students, use a left outer join. Every row of the left table appears; where there's no match, the department columns are filled with null."],
      ["8:55", "A right outer join is the mirror image, and a full outer join keeps unmatched rows from both sides. In practice most people rewrite a right join as a left join by swapping the tables."],
      ["11:20", "A natural join matches on every column with the same name. It's short to write, but dangerous: add a column called name to Departments and suddenly the join compares student names with department names."],
      ["13:40", "The cross join, or Cartesian product, pairs every row with every row. Ten thousand students times fifty departments is half a million rows, so you almost never want it by accident."],
      ["15:50", "A self join joins a table with itself, using two aliases. The classic example is an Employees table where each employee has a manager id pointing to another employee."],
      ["18:05", "On performance: the database picks a join algorithm for you. Nested loop joins are good when one side is small or there's an index; hash joins are good for large unsorted tables; sort-merge joins when both inputs are already sorted."],
      ["20:10", "Quick check: if a student has a department id that doesn't exist, which joins keep that student? Left and full outer joins. Good."],
      ["21:30", "Let's move on to keys. A super key is any set of columns that uniquely identifies a row. Student id is one; student id plus name is also one, just not a minimal one."],
      ["23:45", "A candidate key is a minimal super key: remove any column and it stops being unique. A table can have several candidate keys, for example student id and email."],
      ["25:50", "We pick one candidate key as the primary key. The others are called alternate keys. A foreign key is a column that refers to a primary key in another table, like department id in Students."],
      ["28:15", "Now, functional dependencies. We write X arrow Y, meaning: if two rows agree on X, they must agree on Y. Student id determines name, for example."],
      ["30:40", "Some dependencies follow from others. Armstrong's axioms let us derive them: reflexivity, augmentation and transitivity. If A determines B and B determines C, then A determines C."],
      ["33:20", "The closure of a set of attributes, written X plus, is everything X determines. To check whether X is a key, compute X plus and see if it contains every column."],
      ["35:45", "Worked example: the relation R with A, B, C, D, and dependencies A to B, B to C, and C D to A. A plus is A, B, C. Not a key, because it doesn't give D. But A D plus gives everything, so A D is a candidate key."],
      ["38:30", "Is it the only one? B D plus: B gives C, C D gives A, so B D is a key too. And so is C D. Three candidate keys. Finding all of them is a common exam question."],
      ["41:05", "So remember the method: start from the columns that never appear on a right side; they must be in every key."],
      ["42:50", "Why do we care? Because a badly designed table causes anomalies. Imagine one table with student id, name, course id, course title and instructor."],
      ["44:30", "Update anomaly: the course title is repeated for every student, so renaming the course means updating many rows, and missing one leaves the data inconsistent."],
      ["46:05", "Insertion anomaly: you can't add a new course until a student enrols. Deletion anomaly: if the last student drops the course, you lose the course entirely."],
      ["48:10", "Normalisation fixes this by splitting tables. First normal form: every column holds a single atomic value, so no lists of phone numbers in one cell."],
      ["50:35", "Second normal form: in first normal form, and no non-key column depends on only part of a composite key. In our table, course title depends on course id alone, which is part of the key student id plus course id. So it violates 2NF."],
      ["53:20", "Third normal form: no non-key column depends on another non-key column, which is a transitive dependency. If instructor determines instructor office, then office must move to its own table."],
      ["56:00", "Boyce-Codd normal form is stricter: for every dependency X to Y, X must be a super key. Most 3NF tables are already in BCNF; the difference shows up with overlapping candidate keys."],
      ["58:40", "When you decompose, check two properties. Lossless join: joining the pieces back gives exactly the original table, no extra rows. And dependency preservation: every dependency can still be checked inside one table."],
      ["1:01:10", "BCNF always allows a lossless decomposition but not always a dependency-preserving one. 3NF gives you both, which is why many real designs stop at 3NF."],
      ["1:03:00", "For next week: normalise the library schema on the handout up to BCNF and bring your decomposition. Thanks everyone."],
    ]),
  ),
  notes: {
    summary:
      "A DBMS lecture on combining and designing tables. It covers the kinds of join (inner, outer, natural, cross, self) and how databases run them; keys and functional dependencies, with a worked example of finding every candidate key using attribute closure; and normalisation from 1NF to BCNF, the anomalies it prevents, and lossless, dependency-preserving decomposition.",
    keyPoints: [
      "An inner join drops unmatched rows; left, right and full outer joins keep them and fill the gaps with NULL",
      "A candidate key is a minimal super key; the primary key is the candidate key you choose",
      "X is a super key exactly when its closure X+ contains every column",
      "Columns that never appear on the right side of a dependency are in every candidate key",
      "2NF removes partial dependencies, 3NF removes transitive ones, BCNF requires every determinant to be a super key",
      "3NF can always be reached with a lossless, dependency-preserving decomposition; BCNF sometimes loses dependencies",
    ],
    actionItems: ["Normalise the library schema on the handout up to BCNF and bring the decomposition next week"],
    keywords: ["inner join", "outer join", "candidate key", "functional dependency", "attribute closure", "normalisation", "BCNF"],
    markdown: `## Joins (0:00 - 21:30)

### Inner and outer joins
- **Inner join** keeps only pairs of rows where the condition holds; unmatched rows disappear
- **Left outer join** keeps every row of the left table; the missing right columns become NULL
- **Right outer join** is the mirror image; **full outer join** keeps unmatched rows from both sides

### Other joins
- **Natural join** matches every column with the same name: short, but breaks when a same-named column is added
- **Cross join** is the Cartesian product: 10,000 students x 50 departments = 500,000 rows
- **Self join** joins a table with itself using two aliases, e.g. employees and their managers

### How the database runs a join
- **Nested loop:** one side is small, or there is an index
- **Hash join:** large, unsorted inputs
- **Sort-merge:** both inputs already sorted

## Keys and functional dependencies (21:30 - 42:50)

### Keys
- **Super key:** any set of columns that identifies a row
- **Candidate key:** a minimal super key; a table can have several (student id, email)
- **Primary key:** the chosen candidate key; the others are alternate keys
- **Foreign key:** refers to the primary key of another table

### Functional dependencies
- X -> Y: rows that agree on X agree on Y
- **Armstrong's axioms:** reflexivity, augmentation, transitivity
- **Attribute closure X+:** everything X determines; X is a super key if X+ has every column

### Worked example
- R(A, B, C, D) with A -> B, B -> C, CD -> A
- D never appears on a right side, so it is in every key
- Candidate keys: **AD, BD and CD**

## Normal forms (42:50 - 1:04:05)

### Anomalies in a badly designed table
- **Update:** repeated data has to change in many rows
- **Insertion:** a course can't be added before a student enrols
- **Deletion:** removing the last student loses the course

### The normal forms
| Form | Rule |
|---|---|
| 1NF | Atomic values only |
| 2NF | No non-key column depends on part of a composite key |
| 3NF | No non-key column depends on another non-key column |
| BCNF | For every X -> Y, X is a super key |

### Decomposition
- **Lossless join:** joining the pieces gives back exactly the original table
- **Dependency preservation:** every dependency can be checked inside one table
- BCNF is always lossless but may lose dependencies; 3NF keeps both`,
  },
  mindmap: `# Joins, Keys and Normalisation
## Joins
### Inner join
### Outer joins: left, right, full
### Natural, cross and self joins
### Algorithms: nested loop, hash, sort-merge
## Keys
### Super key
### Candidate key
### Primary and foreign keys
## Functional dependencies
### Armstrong's axioms
### Attribute closure
### Finding every candidate key
## Normal forms
### Anomalies
### 1NF, 2NF, 3NF
### BCNF
### Lossless, dependency-preserving decomposition`,
  flashcards: [
    {
      front: "Which joins keep a student whose department id has no match in Departments?",
      back: "A left outer join (with Students on the left) and a full outer join.",
      reviewed: { repetitions: 2, interval: 6, dueInHours: 3 * DAY },
    },
    {
      front: "What is a candidate key?",
      back: "A minimal super key: a set of columns that identifies each row, where removing any column breaks uniqueness.",
      reviewed: { repetitions: 2, interval: 6, dueInHours: 3 * DAY },
    },
    {
      front: "How do you check whether a set of attributes X is a super key?",
      back: "Compute its closure X+ using the functional dependencies. X is a super key if X+ contains every column.",
    },
    {
      front: "R(A, B, C, D) with A -> B, B -> C and CD -> A: what are the candidate keys?",
      back: "AD, BD and CD. D never appears on a right side, so it is in every key.",
    },
    {
      front: "What does second normal form (2NF) forbid?",
      back: "A non-key column that depends on only part of a composite key (a partial dependency).",
    },
    {
      front: "Why do many real designs stop at 3NF instead of BCNF?",
      back: "3NF can always be reached with a lossless, dependency-preserving decomposition; BCNF is always lossless but may lose dependencies.",
    },
    {
      front: "When is a hash join a good choice?",
      back: "When both inputs are large and unsorted, and there is no useful index.",
    },
  ],
};

const meeting = {
  ageHours: 26,
  title: "Product sync: mobile app launch",
  sourceType: "live",
  duration: seconds("9:12"),
  speakerNames: { "Speaker 1": "Priya", "Speaker 2": "Marcus", "Speaker 3": "Elena" },
  transcript: transcript(
    timeline(seconds("9:12"), [
      ["0:00", "Okay, let's start. The goal today is to decide whether we can still launch the mobile app on the 24th, and what we cut if we can't.", "Speaker 1"],
      ["0:18", "Engineering status first. Login, notes and offline sync are done. Push notifications are about two days out, and the payment screen is the risk.", "Speaker 2"],
      ["0:41", "What's the risk with payments?", "Speaker 1"],
      ["0:46", "The provider's sandbox keeps timing out, so we can't finish testing refunds. I've opened a ticket with them but no reply yet.", "Speaker 2"],
      ["1:10", "From design, the onboarding screens are final. The one open item is the empty state for the notes list; I have two versions and I'd like a decision today.", "Speaker 3"],
      ["1:34", "Let's look at those at the end. Marcus, if payments slip, can we launch without them?", "Speaker 1"],
      ["1:44", "Yes, Priya. We could ship with the free plan only and add the upgrade screen in an update. That's a feature flag, maybe half a day of work.", "Speaker 2"],
      ["2:20", "That changes the onboarding though. The third screen talks about the premium plan.", "Speaker 3"],
      ["2:31", "Then we need a version of that screen without premium, just in case. Elena, can you do that?", "Speaker 1"],
      ["2:40", "I can do that by Thursday.", "Speaker 3"],
      ["3:05", "What about the app store review? Last time it took four days.", "Speaker 1"],
      ["3:14", "Apple asked for a demo account last time. We should prepare one this time so the review isn't blocked.", "Speaker 2"],
      ["3:40", "Good point. I'll set up the reviewer account and the release notes.", "Speaker 1"],
      ["4:10", "One more thing: crash reporting. We have it on Android but not on iOS yet. I'd like that before launch, it's an hour of work.", "Speaker 2"],
      ["4:32", "Agreed, that's a must.", "Speaker 1"],
      ["5:15", "Okay, the empty state. Version A is an illustration with one button, record your first note. Version B shows three example notes you can open.", "Speaker 3"],
      ["5:48", "B is more work, because the examples have to be real data in the app.", "Speaker 2"],
      ["6:02", "I like B for new users, but not for launch. Let's ship A and test B after launch.", "Speaker 1"],
      ["6:20", "Fine by me. I'll hand over the final assets for A tomorrow.", "Speaker 3"],
      ["7:05", "So, decision: we keep the 24th. If the payment sandbox isn't fixed by Friday, we launch with the free plan only, with payments behind a flag.", "Speaker 1"],
      ["7:30", "I'll build the flag first, so either way we're ready.", "Speaker 2"],
      ["8:10", "Let's recap the owners. Marcus: the feature flag, iOS crash reporting, and chasing the payment provider. Elena: onboarding without premium by Thursday, and the empty state assets tomorrow. Me: the reviewer account and release notes.", "Speaker 1"],
      ["8:55", "Next sync is Friday morning, where we make the payments call. Thanks, everyone.", "Speaker 1"],
    ]),
  ),
  notes: {
    summary:
      "The team kept the mobile app launch on the 24th. Payments are the main risk because the provider's sandbox keeps timing out; if it isn't fixed by Friday, the app launches with the free plan only and payments behind a feature flag. The simpler empty state (version A) ships at launch, iOS crash reporting is added before release, and a reviewer account is prepared for the app store.",
    keyPoints: [
      "Launch date stays the 24th",
      "Payments are blocked by the provider's sandbox timing out; the call is made at Friday's sync",
      "Fallback: launch with the free plan only, payments behind a feature flag (about half a day of work)",
      "The onboarding needs a version of screen 3 without the premium plan",
      "Empty state: ship version A at launch, test version B afterwards",
      "iOS crash reporting is required before launch",
    ],
    actionItems: [
      "Marcus: build the payments feature flag",
      "Marcus: add crash reporting on iOS",
      "Marcus: chase the payment provider about the sandbox timeouts",
      "Elena: onboarding screen without the premium plan, by Thursday",
      "Elena: hand over the final assets for empty state A tomorrow",
      "Priya: set up the app store reviewer account and write the release notes",
    ],
    keywords: ["launch", "payments", "feature flag", "onboarding", "app store review", "crash reporting"],
    markdown: `## Launch decision
- The launch stays on **the 24th**
- If the payment sandbox isn't fixed **by Friday**, launch with the **free plan only**, payments behind a feature flag

## Status
- **Engineering:** login, notes and offline sync done; push notifications about two days away; payments blocked by sandbox timeouts (ticket open with the provider)
- **Design:** onboarding final, but screen 3 mentions the premium plan, so a version without it is needed

## App store review
- The last review took four days, and Apple asked for a demo account
- Prepare a reviewer account and the release notes in advance

## Empty state for the notes list
- **Version A:** an illustration and a "record your first note" button; ships at launch
- **Version B:** three example notes; more work, tested after launch

## Before launch
- Crash reporting on iOS (already on Android), about an hour of work`,
  },
  mindmap: `# Mobile app launch sync
## Decision
### Launch on the 24th
### Free plan only if payments slip
## Engineering
### Payment sandbox timing out
### Feature flag for payments
### iOS crash reporting
## Design
### Onboarding without premium
### Empty state: ship A, test B
## App store
### Reviewer account
### Release notes`,
  flashcards: [],
};

const science = {
  ageHours: 3,
  title: "How vaccines train the immune system",
  sourceType: "video",
  duration: seconds("11:24"),
  tags: ["biology"],
  transcript: transcript(
    timeline(seconds("11:24"), [
      ["0:00", "Every vaccine works on the same idea: show the immune system what a germ looks like, without the germ making you sick, so it's ready the next time."],
      ["0:25", "To understand why that works, we need two parts of the immune system. The innate system reacts within hours to anything that looks foreign, but it's the same response every time."],
      ["1:05", "The adaptive system is slower, it takes one to two weeks the first time, but it's specific. It learns the exact shape of one germ."],
      ["1:40", "The shapes it learns are called antigens: usually proteins on the surface of a virus or bacterium."],
      ["2:15", "B cells make antibodies, proteins that stick to one antigen. Antibodies can block a virus from entering cells and mark germs for destruction."],
      ["2:58", "T cells do two jobs. Helper T cells coordinate the response, and cytotoxic T cells find and kill cells that are already infected."],
      ["3:40", "After an infection is cleared, most of these cells die off, but some stay as memory B cells and memory T cells, sometimes for decades."],
      ["4:20", "The second time the same germ shows up, memory cells respond in days instead of weeks, often before you notice any symptoms. A vaccine gives you that memory without the first illness."],
      ["5:05", "There are several ways to show the antigen. Live attenuated vaccines use a weakened germ, like the measles, mumps and rubella vaccine. They give strong, long immunity but aren't suitable for people with weak immune systems."],
      ["5:50", "Inactivated vaccines use a killed germ, like the injected polio vaccine. They're very safe, but usually need several doses or boosters."],
      ["6:30", "Subunit vaccines use only a piece of the germ, such as one protein. The hepatitis B vaccine works this way."],
      ["7:10", "mRNA vaccines give your cells instructions to make the antigen themselves for a short time. The mRNA breaks down within days and never enters the cell's nucleus, so it can't change your DNA."],
      ["7:55", "Why do some vaccines need boosters? Each dose strengthens the memory response, and for some vaccines protection fades over the years."],
      ["8:40", "Herd immunity is the other big idea. When enough people are immune, a germ can't find enough new hosts to spread, which protects people who can't be vaccinated."],
      ["9:25", "The threshold depends on how contagious the disease is. For measles, one of the most contagious, it's about 95 percent."],
      ["10:10", "Side effects like a sore arm or a mild fever for a day are signs the immune system is responding. Serious side effects are rare and are monitored after approval."],
      ["10:50", "So to recap: antigens, the adaptive response, memory cells, and the different ways of presenting the antigen. Next time we'll look at how vaccine trials are run."],
    ]),
  ),
  notes: {
    summary:
      "An introduction to how vaccines work. A vaccine shows the adaptive immune system an antigen without causing the disease, so memory B and T cells can respond in days instead of weeks next time. The video compares live attenuated, inactivated, subunit and mRNA vaccines, explains boosters and herd immunity (about 95 percent for measles), and what common side effects mean.",
    keyPoints: [
      "The innate immune system is fast but generic; the adaptive system is slow the first time but specific",
      "B cells make antibodies; helper T cells coordinate and cytotoxic T cells kill infected cells",
      "Memory cells make the second response take days instead of weeks",
      "Vaccine types: live attenuated, inactivated, subunit and mRNA",
      "mRNA breaks down within days and never enters the nucleus",
      "Herd immunity protects people who can't be vaccinated; the threshold for measles is about 95 percent",
    ],
    actionItems: [],
    keywords: ["antigen", "adaptive immunity", "antibodies", "memory cells", "mRNA vaccine", "herd immunity"],
    markdown: `## The idea behind vaccines
- Show the immune system an **antigen** without causing the disease, so it responds faster next time

## Two parts of the immune system
- **Innate:** reacts within hours, the same way every time
- **Adaptive:** one to two weeks the first time, specific to one antigen
  - **B cells** make antibodies that block germs and mark them for destruction
  - **Helper T cells** coordinate; **cytotoxic T cells** kill infected cells
- **Memory B and T cells** stay after an infection, sometimes for decades, and respond in days

## Types of vaccine
| Type | Contains | Example | Notes |
|---|---|---|---|
| Live attenuated | A weakened germ | MMR | Strong, long immunity; not for weak immune systems |
| Inactivated | A killed germ | Injected polio | Very safe; needs boosters |
| Subunit | One piece, e.g. a protein | Hepatitis B | |
| mRNA | Instructions to make the antigen | | Breaks down in days; never enters the nucleus |

## Boosters and herd immunity
- Each dose strengthens the memory response; some protection fades over the years
- **Herd immunity:** enough immune people stop a germ spreading, protecting those who can't be vaccinated
- The threshold depends on how contagious the disease is: about **95%** for measles

## Side effects
- A sore arm or a mild fever for a day are signs of an immune response
- Serious side effects are rare and monitored after approval`,
  },
  mindmap: `# How vaccines work
## Immune system
### Innate: fast, generic
### Adaptive: slow first time, specific
### B cells and antibodies
### T cells: helper and cytotoxic
### Memory cells
## Vaccine types
### Live attenuated
### Inactivated
### Subunit
### mRNA
## Population
### Boosters
### Herd immunity
## Side effects`,
  flashcards: [
    {
      front: "What is an antigen?",
      back: "A shape the adaptive immune system learns to recognise, usually a protein on the surface of a virus or bacterium.",
    },
    {
      front: "Why is a second infection with the same germ usually milder?",
      back: "Memory B and T cells from the first response react in days instead of one to two weeks.",
    },
    {
      front: "How does a live attenuated vaccine differ from an inactivated one?",
      back: "Live attenuated uses a weakened germ (strong, long immunity; not for weak immune systems). Inactivated uses a killed germ (very safe, but needs boosters).",
    },
    {
      front: "Can an mRNA vaccine change your DNA?",
      back: "No. The mRNA never enters the cell's nucleus and breaks down within days.",
    },
    {
      front: "What is the herd immunity threshold for measles, and why is it so high?",
      back: "About 95 percent, because measles is one of the most contagious diseases.",
    },
  ],
};

export const SAMPLE_NOTES = [lecture, meeting, science];
