const steps = [
  {
    title: "Make a project",
    body: "Describe what you are building and link the exact Hackatime project name, so your hours can be verified.",
    href: "/me?ship=1",
    link: "Create a project",
  },
  {
    title: "Link Hackatime and write build logs",
    body: "Only journaled time counts toward review. Each entry captures the tracked time since your last one.",
    href: "/me/journal",
    link: "Open the build log",
  },
  {
    title: "Ship it",
    body: "Tear the ticket stub on your project card and confirm. You are warned first if tracked time has no journal entry.",
    href: "/me",
    link: "Go to your projects",
  },
  {
    title: "If it comes back",
    body: "A reviewer note lands in the message envelope at the top of your projects page. Edit the project and send it again.",
    href: "/me",
    link: "Go to your projects",
  },
];

export function WelcomeSteps() {
  return (
    <ol className="mt-12 space-y-6">
      {steps.map((step, index) => (
        <li key={step.title} className="border-2 border-pix-ink/20 bg-white px-4 py-3">
          <p className="font-inconsolata text-sm font-bold uppercase tracking-wide text-govuk-text-muted">
            Step {index + 1}
          </p>
          <p className="mt-1 font-inconsolata text-base font-bold uppercase tracking-wide">
            {step.title}
          </p>
          <p className="mt-1 font-inconsolata text-[0.9375rem] leading-[1.75] text-govuk-black">
            {step.body}{" "}
            <a href={step.href} className="underline underline-offset-4">
              {step.link}
            </a>
          </p>
        </li>
      ))}
    </ol>
  );
}
