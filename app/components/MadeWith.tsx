export default function MadeWith() {
  return (
    <span className="pointer-events-auto">
      made with{" "}
      <img
        src="/orpheus-love.png"
        alt=":orpheus-love:"
        width={20}
        height={20}
        style={{ display: "inline-block", height: "1em", width: "auto", verticalAlign: "-0.125em" }}
      />{" "}
      by{" "}
      <a
        href="https://hackclub.enterprise.slack.com/team/U08RVF1BAN4"
        target="_blank"
        rel="noopener noreferrer"
        className="ft-textlink"
        style={{ padding: "0 2px", minHeight: 0 }}
      >
        barnav
      </a>
      {", "}
      <a
        href="https://hackclub.enterprise.slack.com/team/U09H4M0523Z"
        target="_blank"
        rel="noopener noreferrer"
        className="ft-textlink"
        style={{ padding: "0 2px", minHeight: 0 }}
      >
        dsg
      </a>
      {", "}
      <a
        href="https://hackclub.enterprise.slack.com/team/U0A2EKA9FAL"
        target="_blank"
        rel="noopener noreferrer"
        className="ft-textlink"
        style={{ padding: "0 2px", minHeight: 0 }}
      >
        cloud
      </a>{" "}
      and{" "}
      <a
        href="https://hackclub.enterprise.slack.com/team/U0A9DV4BPPH"
        target="_blank"
        rel="noopener noreferrer"
        className="ft-textlink"
        style={{ padding: "0 2px", minHeight: 0 }}
      >
        riitam
      </a>
    </span>
  );
}
