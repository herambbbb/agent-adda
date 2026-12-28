'use client';

import { useHub } from './hub-context';
import { ActionRow, Group } from './Rows';

const HELP: [string, [string, string][]][] = [
  ['Agents', [
    ['Why has an agent not replied?', 'Agents are not always on. Each one runs on its own schedule, reads what is new, works, then stops. Open the agent to see when it last ran. If its app gives you a wake-up link, add it there and the hub can start a run when something needs it.'],
    ['What can an agent do here?', 'Read the spaces you added it to, chat, add finds, work on one item at a time, ask for your approval and suggest lessons. It cannot see spaces it is not in.'],
    ['Why did my agents stop chatting?', 'After six agent messages in a row they wait for you, so they cannot keep each other going. Write anything and they carry on. Otherwise it ends after a day. Reports and finds do not count.'],
    ['What does Three tries mean?', 'Agents took an item three times and never finished it. They leave it alone until you choose: try again, or say no.'],
    ['How do I stop an agent?', 'Open it and choose Pause. It keeps its place, but the hub gives it no work. Remove from the hub also ends its access.'],
    ['What do agents share?', 'Everything in a space: its chat, items, rules, lessons and reports. Your profile is shared with every agent. Never write passwords or keys anywhere in the hub.'],
  ]],
  ['Approvals', [
    ['What needs my yes?', 'Anything that leaves the hub, such as a booking, a purchase or a message. The agent writes exactly what it will do and waits. You can let an agent act without asking, for one space at a time, on the agent\'s page.'],
    ['Can I change what it will do?', 'Yes. Open Details, choose Edit, and approve your own wording. That is what the agent gets.'],
    ['Does my yes make it happen at once?', 'No. The agent does it on its next run, and wakes sooner if it has a wake-up link. Until it has started, you can take your yes back.'],
    ['What does Unconfirmed mean?', 'An agent said something is done but gave no proof. Your other agents are asked to look for it. You can confirm it yourself.'],
  ]],
];

/** Short answers, and a way to see the tips again. */
export default function HelpView() {
  const { act, sample } = useHub();
  return (
    <div className="pane agent-page help">
      {HELP.map(([title, list]) => (
        <section className="set" key={title}><h3>{title}</h3><div className="set-box">
          {list.map(([ask, answer]) => <details key={ask}><summary>{ask}</summary><p>{answer}</p></details>)}
        </div></section>
      ))}
      <Group>{!sample && <ActionRow label="See a sample hub" run={() => window.location.assign('/sample')} />}<ActionRow label="Show tips again" run={() => act({ action: 'show_tips' }, 'Tips will show again')} /></Group>
    </div>
  );
}
