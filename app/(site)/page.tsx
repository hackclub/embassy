import Image from "next/image";

const steps = [
  ["01", "Get an idea", "An ID, a login screen, an NFC badge, or anything else about identity."],
  ["02", "Start building", "Sketch it, plan it, or open your editor and make the first thing."],
  ["03", "Log your hours", "Hackatime keeps track of the time you spend making your project."],
  ["04", "Ship it", "Submit from your Embassy profile when your project is ready to travel."],
  ["05", "We review", "Real humans look at every project and send you notes if it needs another pass."],
  ["06", "Get your papers", "Approved projects earn a Hack Club Passport and/or ID, mailed to your door."],
] as const;

const faqs = [
  ["What do I have to build?", "Anything that explores identity. Make an ID system, a login flow, a badge reader, a passport generator, or something nobody has thought of yet."],
  ["How much time do I need?", "Spend 7 hours building. Those hours can be on one project or spread across a few experiments."],
  ["Can beginners participate?", "Absolutely. Embassy is for learning by making, so your first project is welcome here."],
  ["How do I submit?", "Create or update your project from your Embassy profile at /me, then submit it for review."],
  ["What do I get?", "Approved projects earn a real Hack Club Passport and/or ID, mailed to your door. It also works with Attend at Hack Club events."],
  ["Is this free?", "Yes. Embassy is a Hack Club program, and there is no cost to participate or receive an approved reward."],
  ["When will my reward arrive?", "After review, we prepare and mail your reward. It may take a little while—this is a tiny operation run by real humans."],
  ["I have another question…", "Come say hi in the Hack Club Slack or email passports@hackclub.com. We would love to hear from you."],
] as const;

export default function Home() {
  return (
    <div className="embassy-home">
      <div className="embassy-grain" aria-hidden="true" />
      <header className="embassy-hero" id="top">
        <div className="embassy-hero__content">
          <div className="embassy-hero__copy">
            <h1>your identity, but real</h1>
            <p className="embassy-hero__intro">Build things around identity, ship them, and earn a physical Hack Club Passport or ID. It works with Attend for checking in at Hack Club events, or you can keep it as a keepsake. Doesn&apos;t hurt :D</p>
          </div>
          <div className="embassy-hero__art">
            <Image src="/embassy-passport.png" alt="A pixel-art Hack Club Passport" width={550} height={590} priority />
          </div>
        </div>
      </header>

      <main>
        <section className="embassy-section embassy-section--cream" id="about">
          <div className="embassy-section__body embassy-two-col">
            <h2>what is<br /><span>Embassy?</span></h2>
            <div><p className="embassy-lede">Embassy is a build-to-earn program for curious hackers. Make something about identity, submit it for review, and earn a real Hack Club Passport and/or ID.</p></div>
          </div>
        </section>

        <section className="embassy-section embassy-section--ink" id="how">
          <div className="embassy-section__body"><h2>how it <span>works</span></h2><div className="embassy-steps">{steps.map(([number, title, body]) => <div className="embassy-step" key={number}><span className="embassy-step__number">{number}</span><div><h3>{title}</h3><p>{body}</p></div></div>)}</div></div>
        </section>

        <section className="embassy-section embassy-section--yellow" id="hours">
          <div className="embassy-section__body embassy-two-col embassy-two-col--wide"><h2><span>7</span><br />hours</h2><div><p className="embassy-lede">Seven hours is enough to make something worth showing someone.</p><p>Code for seven hours, on a single project or across a handful of experiments, and you can submit. Build a game about a philosophical fridge. Make a badge that opens your bedroom door. Design a new way for your friends to sign in.</p><p>The point is not to build the most important thing. It is to build the thing you cannot stop thinking about.</p></div></div>
        </section>

        <section className="embassy-section embassy-section--lavender" id="faq">
          <div className="embassy-section__body embassy-two-col"><h2>questions<span>?</span></h2><div className="embassy-faqs">{faqs.map(([question, answer], index) => <details key={question}><summary><span>{String(index + 1).padStart(2, "0")}</span>{question}<b>+</b></summary><p>{answer}</p></details>)}</div></div>
        </section>
      </main>
    </div>
  );
}
