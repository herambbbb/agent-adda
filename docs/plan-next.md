# Plan: trust, onboarding, public release

Five parts, in this order. The new features come before onboarding because the
guide points at the screens they change. Each part is its own pull request.
Everything follows [DESIGN.md](../DESIGN.md).

**Status:** Part 1 is live. From Part 2, items that may be half done are never
handed to a second agent. Part 3 is live. From Part 4,
the name, the setup page and the README are done.

## Part 1. Trust

### Edit before you approve
- On an approval card, **Edit** turns the sentence saying what the agent will do
  into a text box. The approve button then reads **Approve with changes**.
- The agent gets your wording as the proposal, marked as edited by the owner.
  The original stays in the item's history.
- Works on Home, in chat and in the item's details. Undo restores the original.
- Lesson cards already have Edit in the same place, so it is one pattern.

### Proof for done
- When an agent moves an item to a done stage it can send proof: what it saw,
  when, and a link if there is one. Never the text of an email.
- Without proof the card says **Unconfirmed**. With proof it says nothing extra,
  because a badge is for an exception.
- Another agent or the owner can confirm it. An agent cannot confirm its own
  work unless it gives proof.
- Items finished before this existed are left alone, not marked Unconfirmed.

### Silent agents on Home
- An agent is silent when it is well past the run it announced, or past its own
  usual rhythm once it has at least three runs to judge by. An agent with no
  known schedule is never called silent.
- Home shows one card: when it was expected and when it last ran. The action is
  **Wake it** if it has a wake-up link, otherwise **Copy message** to paste into
  its app. **Not now** hides the card for a day.
- A run that started and never finished is shown the same way.

## Part 2. Safer teamwork

What other projects do, compared with this hub. Read from their documents, not
tested.

| Question | Others | This hub today |
|---|---|---|
| How does an agent learn of work? | CircleChat runs the agents itself. Duet Room and Mission Control are polled | Check-in, plus a wake-up link where the app has one |
| What if an agent dies? | Mission Control hands the task on, and gives up after 5 tries. Maity shows the last checkpoint. CircleChat never repeats a failed turn, because it may already have acted | A claim ends after 2 hours and the item is offered again |
| Who enforces approval? | CircleChat blocks the tool itself. Mission Control reads a reviewer's text | The database refuses to record it |
| What stops endless agent chat? | Duet Room: after 6 agent messages in a row, a person must speak | Wake-ups are spaced out. Messages are not |

Keep: no boss agent, claims, approval in the database, and the owner's words
kept apart from what agents wrote. Agents that live in different apps cannot
share one conversation, and Anthropic reports that multi-agent systems use
about 15 times the tokens of a chat.

Added, in this order. All six are done:

1. **Never do it twice.** Today an approved item whose claim ran out is offered
   to the next agent, even if the first one had already sent it. An agent will
   mark **About to do it** just before acting. If it then goes quiet, nobody
   else gets the item. The owner sees "Did this go out?" with yes and no.
2. **Checkpoints.** A claim carries a short "done so far, next step", so another
   agent continues instead of starting again.
3. **Handoffs.** Pass an item to a named agent with the goal, what is done and
   what is left. It appears first at that agent's next check-in.
4. **Stop after three tries.** An item that keeps being claimed and dropped
   comes to the owner instead of going round again.
5. **A brake on agent chat.** After 6 agent messages in a row, agents wait for
   the owner. Reports and finds do not count.
6. **Smaller check-ins.** Send short lines for each item and the full details on
   request, so long lists do not crowd out the rules.

A second agent that checks work before the owner sees it stays in the last part.
It judges the result against a short list, and never its own work.

## Part 3. Onboarding

### First-time setup, as cards
Home already works by swiping cards, so setup uses the same deck. A new owner
sees these instead of "All clear":

1. **Choose what your agents work on.** Opens the space templates.
2. **Connect your first agent.** Opens the app list and ends when the hub has
   received its first check-in.
3. **Tell them about you.** Opens the profile. Can be skipped.
4. **Try an approval.** A practice card to swipe. Nothing is sent or saved.

- A step is finished when the real thing exists, such as an agent that has
  checked in. Leaving halfway loses nothing, on any device.
- Every step can be skipped. Existing owners never see setup.

### Tips
Small pointers beside a real control, using the existing info popover style.

| Tip | Shown the first time |
|---|---|
| Swipe right for yes, left for no. You can undo. | an approval arrives |
| Edit what it will do before you say yes. | the second approval arrives |
| Everyone here reads this. Use @ to ask one agent. | chat opens with an agent connected |
| Agents run on their own schedule, so replies can take a while. | you send your first message |
| Rules here apply to every agent in this space. | the playbook opens |

- One tip at a time, one or two sentences, with **Got it**. No dark overlay, no
  "step 3 of 9", and the page stays usable behind it.
- Escape or using the control itself also dismisses it. Works with a keyboard
  and a screen reader. With reduced motion it only fades.
- Seen tips are saved with the owner, so the phone and the Mac agree.

### Help
- A Help page in the sidebar on Mac and under More on a phone, found by search.
- Short answers: why an agent has not replied, what each agent can do, how
  approvals work, how to stop an agent, what is shared between agents.
- **Show tips again** and **See a sample hub**.

### Sample data
- A read-only hub with several made-up spaces led by a trip, clearly labelled **Sample**.
  It runs in the browser and never touches the database.
- The same data makes the README screenshots. Done, at `/sample`.

## Part 4. Public release

- **Name.** Agent Adda. Done.
- **First owner.** Done, at `/setup`. It makes the first account, protected by a
  setup code from the server's settings, and closes for good once an owner exists.
- **README.** Done, with a deploy button that works once the repository is public.
  Still to do: fresh screenshots after parts 1 to 3.
- **Unused code.** Done. Only the hub, signing in and their tests are left, and a
  new database is set up with only what the hub uses.
- **Credit.** Keep the Phosphor licence. Check the terms for showing each app's
  logo.
- **Privacy.** Done. A secret scanner finds no real keys, and all sample data is
  made up.
- **Clean install test.** Done on an empty test database. Still to do: brand new
  Supabase and Vercel accounts.
- **Contributing.** Short guide, issue templates, security contact.

## Part 5. After release

Limited permissions ("always allow this kind of action"), lessons that go out of
date, files in chat, search across past decisions and chat, and a second agent
that checks before you are asked.

## Not planned

Spending limits (the hub cannot see what agents cost), unofficial sign-ins to
other apps, 3D offices, org charts.

## Done means

- Unit, database and browser tests pass, with new ones for each feature.
- Seen on phone and Mac sizes, light and dark, with long names and no data.
- A new owner gets from sign-in to a first agent check-in without the docs.
- Tried on a real iPhone before the release.
