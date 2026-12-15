<script lang="ts">
  import {
    ArrowRight,
    Camera,
    ChevronDown,
    Crosshair,
    Hand,
    ListOrdered,
    Lock,
    ScanEye,
    SlidersHorizontal,
    Target,
    Timer,
    TrendingUp,
    Volume2,
  } from "@lucide/svelte";
  import PhoneShot from "$lib/features/site/PhoneShot.svelte";

  /**
   * The public landing page (docs/public-site.md). Every claim here is
   * checked against the app; see the doc before changing the copy.
   */

  const steps = [
    {
      icon: Camera,
      title: "Set up your phone",
      text: "Stand it to the side of your shooting arm, far enough back that your whole body is in the frame. The app tells you when you're in position.",
    },
    {
      icon: Volume2,
      title: "Shoot",
      text: "There's nothing to tap between shots. The app picks up each shot on its own and reads back up to three things to work on.",
    },
    {
      icon: ScanEye,
      title: "Review",
      text: "Open any shot and step through five moments: Load, Rise, Set point, Release and Finish. Anything off is marked on your body.",
    },
  ];

  const benefits = [
    {
      icon: Target,
      title: "Fix the right thing first",
      text: "Every shot gets a Form score and a Timing score out of 100. The readback starts with the biggest miss and stops at three, one per body part.",
    },
    {
      icon: Volume2,
      title: "Hear it while you can still feel it",
      text: "Feedback is spoken right after the shot, so you can adjust on the next rep without walking over to your phone.",
    },
    {
      icon: Crosshair,
      title: "Measured against elite shooters",
      text: "Your positions are compared with how nine elite shooters move at the same five moments, each of them counted equally.",
    },
    {
      icon: ScanEye,
      title: "See it on your own body",
      text: "Step through the shot frame by frame. A ball set before your legs push, or held at the top, is drawn where it happens.",
    },
  ];

  const faqs = [
    {
      q: "What do I need?",
      a: "A phone with a camera, something to stand it on, a ball and a hoop. You also need an account, so your shots and scores are saved.",
    },
    {
      q: "Where should the phone go?",
      a: "To the side of your shooting arm, far enough back to see you from head to feet. Straight side-on works best; the app accepts up to about 35° toward the front or back.",
    },
    {
      q: "I shoot left-handed. Does it work?",
      a: "Yes. Pick your shooting hand when you set up your profile.",
    },
    {
      q: "Does it count makes and misses?",
      a: "No. It watches your body, not the ball or the rim, so it can't tell whether a shot went in.",
    },
    {
      q: "Is my video uploaded?",
      a: "No. Practice video stays on your phone, and you choose how many recent shots to keep. Your scores and body measurements are saved to your account so you can track your progress.",
    },
    {
      q: "Can I use it with the sound off?",
      a: "Yes. Mute it and read the feedback on screen.",
    },
  ];
</script>

<svelte:head>
  <title>ShotCoach: a shooting coach in your pocket</title>
  <meta
    name="description"
    content="All you need is your phone. After every rep, ShotCoach tells you what to fix, with your form measured against some of the best shooters in the world."
  />
</svelte:head>

<div class="site" data-testid="site">
  <header class="bar">
    <div class="wrap bar-inner">
      <a class="brand" href="/welcome" aria-label="ShotCoach home">
        <span class="dot" aria-hidden="true"></span>ShotCoach
      </a>
      <nav class="links" aria-label="Sections">
        <a href="#how">How it works</a>
        <a href="#benefits">Benefits</a>
        <a href="#checks">What it checks</a>
        <a href="#faq">FAQ</a>
      </nav>
      <div class="actions">
        <a class="link" href="/auth/sign-in" data-testid="site-sign-in"
          >Sign in</a
        >
        <a class="btn btn-sm" href="/auth/sign-up">Get started</a>
      </div>
    </div>
  </header>

  <main>
    <section class="hero">
      <div class="wrap hero-inner">
        <div class="hero-copy">
          <h1 data-testid="site-headline">A shooting coach in your pocket.</h1>
          <p class="lead">
            All you need is your phone. After every rep you hear what to fix,
            with your form measured against some of the best shooters in the
            world.
          </p>
          <div class="cta-row">
            <a class="btn" href="/auth/sign-up" data-testid="site-get-started"
              >Get started <ArrowRight size={18} aria-hidden="true" /></a
            >
            <a class="btn btn-ghost" href="#how">See how it works</a>
          </div>
        </div>
        <PhoneShot
          src="/site/set-point.webp"
          alt="ShotCoach review at Set point: a skeleton with target zones, a red arrow at the hip labelled 'legs still down', and Form 85.2 and Timing 61.1 scores."
          caption="Set point: the ball arrived while the legs were still down."
          eager
        />
      </div>
    </section>

    <section id="how" class="section">
      <div class="wrap">
        <h2>How it works</h2>
        <ol class="steps">
          {#each steps as s, i (s.title)}
            <li class="step">
              <span class="step-num" aria-hidden="true">{i + 1}</span>
              <s.icon size={22} aria-hidden="true" />
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          {/each}
        </ol>
      </div>
    </section>

    <section id="benefits" class="section alt">
      <div class="wrap">
        <h2>Why practise with ShotCoach</h2>
        <div class="cards">
          {#each benefits as b (b.title)}
            <article class="card">
              <span class="icon" aria-hidden="true"><b.icon size={22} /></span>
              <h3>{b.title}</h3>
              <p>{b.text}</p>
            </article>
          {/each}
        </div>
        <p class="note">
          <TrendingUp size={18} aria-hidden="true" />
          Track your Form and Timing averages for today, the last 7 days, your last
          20 shots or all time.
        </p>
      </div>
    </section>

    <section class="section">
      <div class="wrap">
        <h2>What you see in the app</h2>
        <div class="gallery">
          <PhoneShot
            src="/site/practice-card.webp"
            alt="The card shown after a shot: three things to fix, in order, with Form 85.2 and Timing 61.1."
            caption="Right after the shot: what to fix, in order."
          />
          <PhoneShot
            src="/site/ball-wait.webp"
            alt="ShotCoach review at Release: a bar from Set point to Release titled 'Ball still for 0.21 s', split into legs down and legs rising."
            caption="Release: how long the ball sat still, and what the legs were doing."
          />
          <PhoneShot
            src="/site/clean-shot.webp"
            alt="ShotCoach review at Set point for a clean shot: every joint inside its zone, Form 99.3."
            caption="A clean shot: every joint inside its zone."
          />
        </div>
      </div>
    </section>

    <section id="checks" class="section alt">
      <div class="wrap">
        <h2>What it checks</h2>
        <div class="columns">
          <div class="col">
            <h3><ListOrdered size={20} aria-hidden="true" /> Form</h3>
            <ul>
              <li>Knee bend</li>
              <li>Hips over knees</li>
              <li>Back angle</li>
              <li>Elbow height</li>
              <li>
                Hand position: how close the ball is, how high, how far in front
              </li>
              <li>Shoulder shrug, elbow hitch and head drift</li>
            </ul>
          </div>
          <div class="col">
            <h3><Timer size={20} aria-hidden="true" /> Timing</h3>
            <ul>
              <li>Legs pushing when the ball reaches set point</li>
              <li>Ball set before the legs push</li>
              <li>Ball sitting still at set point</li>
              <li>Release starting before the legs are straight</li>
            </ul>
          </div>
        </div>
        <p class="note">
          <SlidersHorizontal size={18} aria-hidden="true" />
          Choose what it talks about: all of it, or just your legs, timing, set point,
          release or posture.
        </p>
      </div>
    </section>

    <section id="targets" class="section">
      <div class="wrap narrow">
        <h2>Where the targets come from</h2>
        <p>
          We measured clips of nine elite shooters at each of the five moments.
          A joint's green zone is where most of them land. Each shooter counts
          once, however many clips we have of them, so no single style sets the
          standard.
        </p>
        <p>
          Timing follows the legs: they should be pushing when the ball reaches
          set point, the ball shouldn't stop there, and the release should start
          before the legs are straight.
        </p>
      </div>
    </section>

    <section id="faq" class="section alt">
      <div class="wrap narrow">
        <h2>Questions</h2>
        <div class="faq">
          {#each faqs as f (f.q)}
            <details>
              <summary>
                {f.q}
                <ChevronDown size={20} aria-hidden="true" />
              </summary>
              <p>{f.a}</p>
            </details>
          {/each}
        </div>
        <p class="note">
          <Lock size={18} aria-hidden="true" />
          Practice video never leaves your phone.
        </p>
      </div>
    </section>

    <section class="section final">
      <div class="wrap narrow center">
        <Hand size={28} aria-hidden="true" />
        <h2>Ready for your next session?</h2>
        <p>Create an account, stand your phone up and start shooting.</p>
        <a class="btn" href="/auth/sign-up"
          >Get started <ArrowRight size={18} aria-hidden="true" /></a
        >
      </div>
    </section>
  </main>

  <footer class="foot">
    <div class="wrap foot-inner">
      <span>© {new Date().getFullYear()} ShotCoach</span>
      <a href="/auth/sign-in">Sign in</a>
    </div>
  </footer>
</div>

<style>
  .site {
    --wrap: 1080px;
    min-height: 100dvh;
    line-height: 1.55;
  }
  .wrap {
    max-width: var(--wrap);
    margin: 0 auto;
    padding: 0 var(--sc-space-5);
  }
  .narrow {
    max-width: 720px;
  }
  .center {
    text-align: center;
    display: grid;
    justify-items: center;
    gap: var(--sc-space-3);
  }
  h1,
  h2,
  h3 {
    line-height: 1.2;
    margin: 0;
  }
  h1 {
    font-size: clamp(2.1rem, 6vw, 3.4rem);
    letter-spacing: -0.02em;
  }
  h2 {
    font-size: clamp(1.5rem, 4vw, 2.1rem);
    margin-bottom: var(--sc-space-5);
  }
  h3 {
    font-size: 1.1rem;
  }
  p {
    margin: 0;
    color: var(--sc-text-dim);
  }
  a {
    color: inherit;
  }

  /* Top bar */
  .bar {
    position: sticky;
    top: 0;
    z-index: 10;
    background: color-mix(in srgb, var(--sc-surface) 88%, transparent);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--sc-border);
  }
  .bar-inner {
    display: flex;
    align-items: center;
    gap: var(--sc-space-5);
    height: 60px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: var(--sc-space-2);
    font-weight: 800;
    font-size: 1.1rem;
    text-decoration: none;
  }
  .dot {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--sc-primary);
  }
  .links {
    display: none;
    gap: var(--sc-space-5);
  }
  .links a,
  .link {
    color: var(--sc-text-dim);
    text-decoration: none;
    font-size: 0.95rem;
  }
  .links a:hover,
  .link:hover {
    color: var(--sc-text);
  }
  .actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: var(--sc-space-4);
  }

  /* Buttons */
  .btn {
    display: inline-flex;
    align-items: center;
    gap: var(--sc-space-2);
    padding: 12px 20px;
    border-radius: 999px;
    background: var(--sc-primary);
    color: #111;
    font-weight: 700;
    text-decoration: none;
  }
  .btn:hover {
    background: var(--sc-primary-dim);
  }
  .btn-sm {
    padding: 8px 14px;
    font-size: 0.9rem;
  }
  .btn-ghost {
    background: transparent;
    color: var(--sc-text);
    border: 1px solid var(--sc-border);
  }
  .btn-ghost:hover {
    background: var(--sc-card);
  }
  a:focus-visible,
  summary:focus-visible {
    outline: 2px solid var(--sc-primary);
    outline-offset: 3px;
  }

  /* Hero */
  .hero {
    padding: var(--sc-space-6) 0 56px;
  }
  .hero-inner {
    display: grid;
    gap: 40px;
    align-items: center;
  }
  .hero-copy {
    display: grid;
    gap: var(--sc-space-5);
  }
  .lead {
    font-size: 1.15rem;
    max-width: 34em;
  }
  .cta-row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sc-space-3);
  }

  /* Sections */
  .section {
    padding: 64px 0;
  }
  .alt {
    background: var(--sc-card);
  }
  .section p + p {
    margin-top: var(--sc-space-4);
  }

  .steps {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: var(--sc-space-5);
  }
  .step {
    position: relative;
    display: grid;
    gap: var(--sc-space-2);
    padding: var(--sc-space-5);
    border: 1px solid var(--sc-border);
    border-radius: var(--sc-radius);
    color: var(--sc-primary);
  }
  .step h3 {
    color: var(--sc-text);
  }
  .step-num {
    position: absolute;
    top: var(--sc-space-4);
    right: var(--sc-space-5);
    font-weight: 800;
    font-size: 1.6rem;
    color: var(--sc-border);
  }

  .cards {
    display: grid;
    gap: var(--sc-space-4);
  }
  .card {
    display: grid;
    gap: var(--sc-space-2);
    padding: var(--sc-space-5);
    background: var(--sc-surface);
    border: 1px solid var(--sc-border);
    border-radius: var(--sc-radius);
  }
  .icon {
    display: inline-grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--sc-primary) 18%, transparent);
    color: var(--sc-primary);
  }

  .note {
    display: flex;
    align-items: center;
    gap: var(--sc-space-2);
    margin-top: var(--sc-space-5);
  }
  .note :global(svg) {
    flex: none;
    color: var(--sc-primary);
  }

  .gallery {
    display: grid;
    gap: 40px;
    justify-items: center;
  }

  .columns {
    display: grid;
    gap: var(--sc-space-5);
  }
  .col h3 {
    display: flex;
    align-items: center;
    gap: var(--sc-space-2);
    margin-bottom: var(--sc-space-3);
  }
  .col h3 :global(svg) {
    color: var(--sc-primary);
  }
  .col ul {
    margin: 0;
    padding-left: 1.2em;
    color: var(--sc-text-dim);
    display: grid;
    gap: var(--sc-space-2);
  }

  .faq {
    display: grid;
    gap: var(--sc-space-2);
  }
  details {
    background: var(--sc-surface);
    border: 1px solid var(--sc-border);
    border-radius: var(--sc-radius-sm);
  }
  summary {
    list-style: none;
    cursor: pointer;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--sc-space-3);
    padding: var(--sc-space-4);
    font-weight: 600;
  }
  summary::-webkit-details-marker {
    display: none;
  }
  summary :global(svg) {
    flex: none;
    color: var(--sc-text-dim);
    transition: transform 0.15s;
  }
  details[open] summary :global(svg) {
    transform: rotate(180deg);
  }
  details p {
    padding: 0 var(--sc-space-4) var(--sc-space-4);
  }

  .final :global(svg) {
    color: var(--sc-primary);
  }
  .final .btn {
    margin-top: var(--sc-space-3);
  }

  .foot {
    border-top: 1px solid var(--sc-border);
    padding: var(--sc-space-5) 0;
    font-size: 0.9rem;
    color: var(--sc-text-dim);
  }
  .foot-inner {
    display: flex;
    justify-content: space-between;
  }

  @media (min-width: 760px) {
    .links {
      display: flex;
    }
    .hero {
      padding: 72px 0 88px;
    }
    .hero-inner {
      grid-template-columns: 1.2fr 1fr;
    }
    .steps {
      grid-template-columns: repeat(3, 1fr);
    }
    .cards {
      grid-template-columns: repeat(2, 1fr);
    }
    .gallery {
      grid-template-columns: repeat(3, 1fr);
      align-items: start;
    }
    .columns {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
