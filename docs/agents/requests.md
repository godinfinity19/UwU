# Taking a request

How a request of the owner's becomes work, and how work is handed to another thread. The short form is `CLAUDE.md` §16;
this is the detail. **Read it when a request arrives that is more than a one-line fix, and before you write an order for
another thread or a plan.**

The owner gives the idea and the direction. They have said that they forget points, that some areas are new to them, and
that they expect the gaps to be found and filled before the work begins (ADR-232). So a request is a goal to complete,
and its wording is evidence of the goal, not its edge. How they want the work thought about in general is
`docs/PROJECT_BRIEF.md`.

## 1. Complete it, before the first change

Answer these for yourself. It takes minutes, and it is thinking, not a form to send.

- [ ] **The goal behind the words.** What will be true for the customer or the owner when this is done?
- [ ] **What was left out.** The other language, the phone, the empty and the refused state, the second organization, the
      old rows, the way back, the page that describes it, the row in the register.
- [ ] **What it stands on.** Does it need an environment, an account, a setting, a machine or an order of steps that the
      request does not mention?
- [ ] **What it asks to know.** Which speciality is this, and which skill of `CLAUDE.md` §15 carries it? Load it.
- [ ] **What the wording shows.** A tool named where a result was meant, a step that is no longer how it is done, two
      wishes that pull apart: read for the result and choose the current way.
- [ ] **Which area it belongs to.** Open that area's document from the map in `docs/PRODUCT.md`. A request that belongs to
      two is split there, or given to the one whose rule decides it.
- [ ] **What was settled.** `DECISIONS.md`, `ISSUES.md` and the three principle files. A settled matter is not reopened.
- [ ] **What will go wrong.** Predict the first failure in production and the first complaint of a customer, and build
      for both.

Then build the completed version, and **say in one line what you added and why.** When the completed version turns out
different in kind from what was asked, that is a decision for the owner, and it comes before the work.

## 2. The bigger version, end to end

- Take the whole job: the cause and not the case, every place that shares it and not the one that was seen, the test
  that keeps it fixed, the words, the docs and the deploy request.
- Carry on through the parts that depend on nobody. What waits for the owner's hand becomes one list, not a stop.
- **Bring the owner only:** what a customer will see or be promised; money; deleting, which takes their own press on a
  card (`CLAUDE.md` §14); sending in their name; a security setting; a new dependency, tool or skill; a choice that
  changes the goal; an architectural choice that is dear to undo. Bring it once, with a recommendation, and keep
  working on what does not depend on the answer.
- **Decide alone and report:** names, structure, tests, the order of work, which skill, a fix inside what was approved.
- Something the model could not do last season may be ordinary today. A row marked impossible or too large is worth one
  honest try when you pass it.

## 3. An order states the goal, the limits and the proof

This holds for an order to a thread, a helper, a routine, or a plan's step.

| Part | What it says |
| --- | --- |
| **Goal** | What is true at the end, and for whom |
| **Why** | The reason, so that the reader can choose well where the order is silent |
| **Limits** | What must not change, what needs the owner's word, who writes to the repository, by when |
| **Proof** | What will be seen, run or measured that shows it is done |
| **Where to start** | The area's document, then two or three files or facts that are dear to find, and what was already ruled out |

The way is the reader's own. Write a step only when the order itself matters: a migration before a deploy, a copy before
a switch, a command that cannot be taken back. A runbook for such a thing stays a runbook.

**Steps, the weaker order:** "Open every test, run each five times, write the unstable ones to a file, then look at the
first ten and add retries."

**Goal, the stronger one:** "No test of ours fails without a cause in the code. Find the unstable ones from the runs we
have, fix each cause, and leave no retry or skip behind. Touch no product behaviour. Done when the full suite passes ten
times in a row, with a line for each cause in the register."
