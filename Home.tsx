import { useState } from "react";
import {
  Orbit,
  ArrowRight,
  ArrowUpRight,
  Database,
  Server,
  Route,
  Network,
  ListChecks,
  ChartNoAxesCombined,
  CheckCircle2,
  CircleX,
  Activity,
} from "lucide-react";

const stages = [
  [
    "Before",
    "14.37",
    "1.79",
    "Both checks returned the expected response with the database connected.",
  ],
  [
    "During",
    "9.67",
    "3.05",
    "Repository search returned a server error while the database connection was blocked. The version check still worked.",
  ],
  [
    "After",
    "37.82",
    "2.85",
    "Both checks passed again once the database connection was restored.",
  ],
];
function Example() {
  const [step, setStep] = useState(1);
  const [, search, version, story] = stages[step];
  const blocked = step === 1;
  return (
    <div className="cp-sample" data-blocked={blocked}>
      <div className="cp-sampleTitle">
        <Activity /> Gitea <span>Staging example</span>
      </div>
      <div className="cp-diagram">
        <div>
          <Server />
          Gitea
        </div>
        <i />
        <div>
          <Route />
          Test relay
        </div>
        <i>{blocked && <CircleX />}</i>
        <div>
          <Database />
          PostgreSQL
        </div>
      </div>
      <div className="cp-readout">
        <div className="cp-phases" role="group" aria-label="Test phase">
          {stages.map(([name], i) => (
            <button
              key={name}
              aria-pressed={i === step}
              onClick={() => setStep(i)}
            >
              {name}
            </button>
          ))}
        </div>
        <div aria-live="polite">
          <div className="cp-reading" data-error={blocked}>
            {blocked ? <CircleX /> : <CheckCircle2 />}Repository search
            <span>HTTP {blocked ? 500 : 200}</span>
            <code>{search} ms</code>
          </div>
          <div className="cp-reading">
            <CheckCircle2 />
            App version<span>HTTP 200</span>
            <code>{version} ms</code>
          </div>
          <p>{story}</p>
        </div>
      </div>
    </div>
  );
}
const steps = [
  {
    icon: Network,
    name: "Connect your app",
    copy: "Run the connector on a dedicated Docker Compose staging host. See the services and routes you share on a map.",
    link: "Add application",
    to: "applications/new",
  },
  {
    icon: ListChecks,
    name: "Review the plan",
    copy: "Describe a scenario in English or Hinglish, or choose tests yourself. Review the target and approve each fault separately.",
    link: "Plan a test",
    to: "planner",
  },
  {
    icon: ChartNoAxesCombined,
    name: "Trace the impact",
    copy: "Compare response times and errors across all three phases. Review suggested fixes and repeat the test after you make a change.",
    link: "View findings",
    to: "findings",
  },
];
export default function Home() {
  return (
    <div className="site">
      <div className="cp-mast">
        <div className="cp-wrap">
          <a href="#/home" className="cp-wordmark">
            <Orbit />
            ChaosPilot
          </a>
          <button
            onClick={() =>
              document.getElementById("workflow")?.scrollIntoView()
            }
          >
            How it works
          </button>
          <a href="#/applications/website">Website check</a>
          <a href="#/history">Test history</a>
          <a className="cp-cta" href="#/workspace">
            Open workspace <ArrowUpRight />
          </a>
        </div>
      </div>
      <div className="cp-wrap cp-hero">
        <div>
          <div className="cp-eyebrow">
            <span /> Application resilience testing
          </div>
          <h1>
            Find failures
            <br />
            <em>before users do.</em>
          </h1>
          <p>
            See how your app handles slow or unavailable services. Test in
            staging, check recovery and find out what to fix.
          </p>
          <div className="cp-actions">
            <a className="cp-cta" href="#/planner">
              Plan a test <ArrowRight />
            </a>
            <a className="cp-cta outline" href="#/applications/new">
              Connect an app
            </a>
          </div>
        </div>
        <Example />
      </div>
      <div id="workflow">
        <div className="cp-wrap">
          <div className="cp-eyebrow">How it works</div>
          <h2>From service map to test results</h2>
          <div className="cp-process">
            {steps.map(({ icon: Icon, name, copy, link, to }, i) => (
              <div key={name}>
                <div>
                  <Icon />0{i + 1}
                </div>
                <h3>{name}</h3>
                <p>{copy}</p>
                <a href={"#/" + to}>
                  {link} <ArrowRight />
                </a>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="cp-wrap cp-quick">
        <div>
          <h2>Just checking a website?</h2>
          <p>
            Verify ownership and check one page without installing a connector.
          </p>
        </div>
        <a href="#/applications/website" className="cp-cta">
          Check a website <ArrowRight />
        </a>
      </div>
    </div>
  );
}
