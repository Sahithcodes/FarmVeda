import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  BarChart3,
  CalendarDays,
  Check,
  ChevronDown,
  CloudSun,
  Droplets,
  Menu,
  Radio,
  Sprout,
  Waves,
  X,
} from 'lucide-react';
import './landing.css';

type PublicLandingPageProps = {
  onOpenAuth: (screen: 'login' | 'signup') => void;
};

const featureItems = [
  { icon: Droplets, title: 'Smart soil monitoring', description: 'Track soil moisture and environmental readings for each registered field.', tag: 'Field data' },
  { icon: Sprout, title: 'Irrigation recommendations', description: 'Review field specific watering advice informed by recent readings and thresholds.', tag: 'Advisory' },
  { icon: BarChart3, title: 'Moisture analytics', description: 'Explore historical readings and moisture trends over time.', tag: 'History' },
  { icon: CloudSun, title: 'Weather insights', description: 'Connect a weather provider when configured, with an honest unavailable state otherwise.', tag: 'Configurable' },
  { icon: Sprout, title: 'Farm and field management', description: 'Keep farms, crop fields, and their growing details in one workspace.', tag: 'Organization' },
  { icon: Radio, title: 'Sensor monitoring', description: 'Associate registered sensors with the right farm and field, and review their latest readings.', tag: 'Monitoring' },
  { icon: Waves, title: 'Sarvam agricultural assistant', description: 'Ask practical questions and explore the assistant’s available guidance.', tag: 'Assistant' },
  { icon: CalendarDays, title: 'Irrigation scheduling', description: 'Review and manage irrigation schedules alongside field recommendations.', tag: 'Planning' },
];

const workflow = [
  'Register a farm',
  'Organize fields and crops',
  'Add each field sensor',
  'Collect soil readings',
  'Review trends and context',
  'Consider an irrigation advisory',
  'Make the watering decision',
];

const faqs = [
  ['What is FarmVeda?', 'FarmVeda is a smart irrigation decision support prototype for organizing farms, monitoring soil readings, and reviewing moisture analytics and watering recommendations.'],
  ['How does FarmVeda monitor soil moisture?', 'Readings can be submitted through the manual sensor form and stored with their selected farm, field, and sensor. Historical readings appear in the monitoring and analytics views.'],
  ['Can I manage more than one farm?', 'Yes. A signed-in account can register and manage multiple farms, with their fields and sensors kept in the same workspace.'],
  ['Does FarmVeda connect to physical sensors?', 'The current project supports registered sensors and manual reading ingestion. A live hardware or device network integration is not included yet.'],
  ['Are the sample readings from real farms?', 'No. The bundled historical demo readings are synthetic and labelled as demo data. They should not be interpreted as real farm measurements.'],
  ['Is the irrigation model trained with machine learning?', 'No. Current irrigation advice uses configurable thresholds and recent reading trends. It is experimental decision support and has not been validated as a predictive model.'],
  ['Can FarmVeda turn on a pump automatically?', 'No. Recommendations are advisory. The application does not control a physical pump.'],
  ['Can I use FarmVeda on a phone?', 'The application is designed as a responsive web app and can be used on desktop and mobile browsers.'],
];

const navLinks = [
  ['Home', '#home'],
  ['Features', '#features'],
  ['How it works', '#how-it-works'],
  ['About', '#about'],
] as const;

const productPreviews = [
  { label: 'Dashboard', src: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=1600&q=80', alt: 'FarmVeda dashboard with farm overview, sensor data, and irrigation insights' },
  { label: 'Sensor Monitoring', src: 'https://images.unsplash.com/photo-1507413245164-6160d8298b31?w=1600&q=80', alt: 'Soil moisture sensor monitoring interface with real-time readings' },
  { label: 'Moisture History', src: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1600&q=80', alt: 'Historical moisture trends and analytics charts over time' },
  { label: 'Irrigation', src: 'https://images.unsplash.com/photo-1625246333195-78d9c38ad449?w=1600&q=80', alt: 'Irrigation recommendations and scheduling interface' },
];

export const PublicLandingPage: React.FC<PublicLandingPageProps> = ({ onOpenAuth }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeWord, setActiveWord] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [activePreview, setActivePreview] = useState(productPreviews[0]);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const taglineRef = useRef<HTMLElement>(null);
  const wasMenuOpen = useRef(false);

  useEffect(() => {
    if (!menuOpen) {
      if (wasMenuOpen.current) menuButtonRef.current?.focus();
      wasMenuOpen.current = false;
      return;
    }
    wasMenuOpen.current = true;
    closeButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
      if (event.key === 'Tab') {
        const panel = document.querySelector<HTMLElement>('.landing-mobile-panel');
        const focusable = panel?.querySelectorAll<HTMLElement>('a,button');
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    const element = taglineRef.current;
    if (!element) return;
    const words = element.querySelectorAll<HTMLElement>('[data-tagline-word]');
    const update = () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setActiveWord(words.length);
        return;
      }
      const rect = element.getBoundingClientRect();
      const progress = Math.max(0, Math.min(1, (window.innerHeight * 0.82 - rect.top) / (rect.height + window.innerHeight * 0.25)));
      setActiveWord(Math.floor(progress * (words.length + 1)));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => { window.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
  }, []);

  const closeMenu = () => setMenuOpen(false);
  const goToAuth = (screen: 'login' | 'signup') => {
    closeMenu();
    onOpenAuth(screen);
  };
  const scrollTo = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    closeMenu();
    document.querySelector(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const tagline = ['Smart', 'Farming.', 'Smarter', 'Living.'];

  return (
  <div className="public-site" id="home">
    <link rel="preload" as="image" href="https://images.unsplash.com/photo-1500937386664-56d1dfef3854?w=2400&q=80" fetchPriority="high" />
    <link rel="preload" as="image" href="https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=1600&q=80" fetchPriority="low" />
    <link rel="preload" as="image" href="https://images.unsplash.com/photo-1507413245164-6160d8298b31?w=1600&q=80" fetchPriority="low" />
    <link rel="preload" as="image" href="https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=1600&q=80" fetchPriority="low" />
    <link rel="preload" as="image" href="https://images.unsplash.com/photo-1625246333195-78d9c38ad449?w=1600&q=80" fetchPriority="low" />
    <a className="landing-skip-link" href="#landing-main">Skip to content</a>
      <header className="landing-nav" aria-label="Main navigation">
        <a className="landing-brand" href="#home" onClick={(event) => scrollTo(event, '#home')} aria-label="FarmVeda home">
          <span className="brand-mark" aria-hidden="true"><Sprout size={19} strokeWidth={1.8} /></span>
          <span>Farm<span>Veda</span></span>
        </a>
        <nav className="landing-desktop-links" aria-label="Page sections">
          {navLinks.map(([label, href]) => <a key={href} href={href} onClick={(event) => scrollTo(event, href)}>{label}</a>)}
        </nav>
        <div className="landing-nav-actions">
          <button className="landing-signin" onClick={() => goToAuth('login')}>Sign in</button>
          <button className="landing-nav-cta" onClick={() => goToAuth('signup')}>Get started <ArrowRight size={15} /></button>
        </div>
        <button ref={menuButtonRef} className="landing-menu-button" aria-label="Open navigation menu" aria-expanded={menuOpen} aria-controls="landing-mobile-panel" onClick={() => setMenuOpen(true)}>
          <Menu size={22} />
        </button>
      </header>

      {menuOpen && <div className="landing-mobile-panel" id="landing-mobile-panel" role="dialog" aria-modal="true" aria-label="Navigation menu">
        <div className="landing-mobile-top">
          <a className="landing-brand" href="#home" onClick={(event) => scrollTo(event, '#home')}><span className="brand-mark"><Sprout size={19} /></span><span>Farm<span>Veda</span></span></a>
          <button ref={closeButtonRef} className="landing-menu-button" onClick={closeMenu} aria-label="Close navigation menu"><X size={22} /></button>
        </div>
        <nav className="landing-mobile-links" aria-label="Page sections">
          {navLinks.map(([label, href], index) => <a key={href} href={href} style={{ animationDelay: `${index * 60}ms` }} onClick={(event) => scrollTo(event, href)}>{label}<ArrowRight size={18} /></a>)}
        </nav>
        <div className="landing-mobile-actions">
          <button className="landing-mobile-login" onClick={() => goToAuth('login')}>Sign in</button>
          <button className="landing-mobile-cta" onClick={() => goToAuth('signup')}>Get started <ArrowRight size={16} /></button>
        </div>
      </div>}

      <main id="landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <img
            className="landing-hero-image"
            src="https://images.unsplash.com/photo-1500937386664-56d1dfef3854?w=2400&q=80"
            alt="Morning light over lush green rice terraces with organized crop rows extending into the distance"
            fetchPriority="high"
            loading="eager"
            onError={(e) => {
              const img = e.currentTarget;
              img.style.display = 'none';
              if (img.parentElement) {
                img.parentElement.style.backgroundColor = '#183d2b';
              }
            }}
          />
          <div className="landing-hero-shade" />
          <div className="landing-hero-content">
            <div className="landing-eyebrow landing-eyebrow-light"><span className="eyebrow-dot" /> Smart Farming. Smarter Living.</div>
            <h1 id="landing-title">Grow smarter.<br />Farm better.<br />Save every drop.</h1>
            <p>Intelligent soil monitoring and agricultural insights that help farmers make better irrigation decisions.</p>
            <div className="landing-hero-actions">
              <button className="landing-primary-button" onClick={() => goToAuth('signup')}>Get started <ArrowRight size={17} /></button>
              <a className="landing-explore-link" href="#features" onClick={(event) => scrollTo(event, '#features')}>Explore features <ArrowDown size={15} /></a>
            </div>
            <div className="landing-proof"><span className="proof-check"><Check size={13} /></span> Connected to a FastAPI and PostgreSQL backend</div>
          </div>
          <div className="landing-image-caption"><span>Mandya, Karnataka</span><span>Field monitoring workspace</span></div>
        </section>

        <section className="landing-challenge section-wrap" aria-labelledby="challenge-title">
          <div className="landing-section-kicker">A clearer view of the field</div>
          <div className="challenge-grid">
            <div className="challenge-copy">
              <h2 id="challenge-title">Good decisions start with better visibility.</h2>
              <p>Watering decisions are difficult when soil conditions, field history, and environmental context are hard to see together.</p>
              <a className="text-link" href="#how-it-works" onClick={(event) => scrollTo(event, '#how-it-works')}>See how FarmVeda works <ArrowRight size={16} /></a>
            </div>
            <div className="challenge-list">
              {['Water use without clear field signals', 'Irrigation timing that is hard to predict', 'Moisture readings scattered across fields', 'Delayed decisions when conditions change'].map((item, index) => <div className="challenge-row" key={item}><span>0{index + 1}</span><p>{item}</p></div>)}
            </div>
          </div>
        </section>

        <section ref={taglineRef} className="landing-manifesto" aria-label="Smart Farming. Smarter Living.">
          <div className="manifesto-inner">
            <span className="landing-section-kicker">FarmVeda in a few words</span>
            <p aria-hidden="true">{tagline.map((word, index) => <span key={word} data-tagline-word className={index < activeWord ? 'manifesto-word is-lit' : 'manifesto-word'}>{word}{index % 2 === 1 ? <br className="manifesto-break" /> : ' '}</span>)}</p>
            <span className="sr-only">Smart Farming. Smarter Living.</span>
          </div>
        </section>

        <section className="landing-features section-wrap" id="features" aria-labelledby="features-title">
          <div className="landing-section-heading">
            <div><span className="landing-section-kicker">One connected workspace</span><h2 id="features-title">Practical tools for more informed watering.</h2></div>
            <p>Bring farm organization, field readings, and irrigation decision support into one clear view.</p>
          </div>
          <div className="landing-feature-grid">
            {featureItems.map(({ icon: Icon, title, description, tag }, index) => <article className="landing-feature" key={title}>
              <div className="feature-topline"><span className="feature-icon"><Icon size={19} strokeWidth={1.8} /></span><span className="feature-index">0{index + 1}</span></div>
              <span className="feature-tag">{tag}</span>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>)}
          </div>
        </section>

        <section className="landing-workflow" id="how-it-works" aria-labelledby="workflow-title">
          <div className="section-wrap workflow-layout">
            <div className="workflow-intro"><span className="landing-section-kicker">A straightforward workflow</span><h2 id="workflow-title">From field setup to an informed decision.</h2><p>FarmVeda connects each step so readings and guidance stay grounded in the field they describe.</p></div>
            <ol className="workflow-list">
              {workflow.map((step, index) => <li key={step}><span className="workflow-node">{index === workflow.length - 1 ? <Check size={16} /> : `0${index + 1}`}</span><span>{step}</span>{index < workflow.length - 1 && <span className="workflow-line" aria-hidden="true" />}</li>)}
            </ol>
          </div>
        </section>

        <section className="landing-product section-wrap" aria-labelledby="product-title">
          <div className="landing-section-heading">
            <div><span className="landing-section-kicker">Built and connected</span><h2 id="product-title">A real workspace for everyday field decisions.</h2></div>
            <p>Explore the working application after signing in. Demo readings are clearly identified as synthetic.</p>
          </div>
          <div className="product-showcase">
            <div className="product-showcase-copy"><span className="showcase-status"><span /> Live application</span><h3>See your farms, sensors, and moisture history together.</h3><p>The FarmVeda workspace connects to the existing API for farm records, sensor readings, analytics, and irrigation advice.</p><button className="text-link" onClick={() => goToAuth('login')}>Open the workspace <ArrowRight size={16} /></button></div>
            <div className="product-preview product-preview-real" aria-label="Screenshots from the running FarmVeda application">
              <div className="preview-topbar"><span className="preview-brand"><span className="brand-mark"><Sprout size={15} /></span> FarmVeda workspace</span><span className="preview-user">Actual application</span></div>
              <div className="preview-tabs" role="tablist" aria-label="Application screenshots">
                {productPreviews.map((preview) => <button key={preview.label} type="button" role="tab" aria-selected={activePreview.label === preview.label} onClick={() => setActivePreview(preview)}>{preview.label}</button>)}
              </div>
              <a className="preview-image-link" href={activePreview.src} target="_blank" rel="noreferrer" aria-label={`View ${activePreview.label} representation`}>
                <img className="preview-image" src={activePreview.src} alt={activePreview.alt} />
              </a>
              <p className="preview-image-caption">Representative interface · synthetic readings are identified in the workspace</p>
            </div>
          </div>
          <div className="product-capabilities"><span><Check size={14} /> Dashboard</span><span><Check size={14} /> Sensor monitoring</span><span><Check size={14} /> Moisture history</span><span><Check size={14} /> Irrigation recommendations</span></div>
        </section>

        <section className="landing-technology" aria-labelledby="technology-title">
          <div className="section-wrap technology-layout"><div><span className="landing-section-kicker">The system behind the fields</span><h2 id="technology-title">Grounded in working technology.</h2><p>Built as a connected web application with persistent farm records and sensor history.</p></div><div className="technology-list"><span>React</span><span>TypeScript</span><span>FastAPI</span><span>Python</span><span>PostgreSQL</span><span>SQLAlchemy</span><span>Threshold and trend analytics</span></div></div>
          <div className="section-wrap technology-note">Irrigation advice is experimental decision support based on thresholds and recent trends. It is not a validated machine learning prediction.</div>
        </section>

        <section className="landing-about section-wrap" id="about" aria-labelledby="about-title"><div className="about-mark"><Sprout size={30} strokeWidth={1.5} /></div><div><span className="landing-section-kicker">Our direction</span><h2 id="about-title">Technology that works with nature.</h2></div><p>FarmVeda aims to make agricultural water management more informed through sensor monitoring, soil moisture analytics, weather information, and thoughtful irrigation decision support.</p></section>

        <section className="landing-faq section-wrap" aria-labelledby="faq-title"><div className="landing-section-heading"><div><span className="landing-section-kicker">Clear answers</span><h2 id="faq-title">Frequently asked questions.</h2></div><p>What FarmVeda does today, explained plainly.</p></div><div className="faq-list">{faqs.map(([question, answer], index) => <article className="faq-item" key={question}><button aria-expanded={openFaq === index} onClick={() => setOpenFaq(openFaq === index ? null : index)}><span>{question}</span><ChevronDown className={openFaq === index ? 'faq-chevron is-open' : 'faq-chevron'} size={19} /></button>{openFaq === index && <p>{answer}</p>}</article>)}</div></section>

        <section className="landing-legal" aria-label="Project information">
        </section>

        <section className="landing-final-cta"><span className="landing-section-kicker">FarmVeda</span><h2>Start farming smarter with FarmVeda.</h2><p>Bring your farms, field readings, and irrigation decisions into one connected workspace.</p><div><button className="landing-primary-button" onClick={() => goToAuth('signup')}>Get started <ArrowRight size={17} /></button><button className="landing-cta-signin" onClick={() => goToAuth('login')}>Sign in</button></div></section>
      </main>

      <footer className="landing-footer"><div className="footer-main"><div className="footer-brand-column"><a className="landing-brand" href="#home" onClick={(event) => scrollTo(event, '#home')}><span className="brand-mark"><Sprout size={19} /></span><span>Farm<span>Veda</span></span></a><p>Smart Farming. Smarter Living.</p><small>Field monitoring and irrigation decision support.</small></div><div className="footer-link-column"><strong>Explore</strong><a href="#features" onClick={(event) => scrollTo(event, '#features')}>Features</a><a href="#how-it-works" onClick={(event) => scrollTo(event, '#how-it-works')}>How it works</a><a href="#about" onClick={(event) => scrollTo(event, '#about')}>About</a></div><div className="footer-link-column"><strong>Workspace</strong><button onClick={() => goToAuth('login')}>Sign in</button><button onClick={() => goToAuth('signup')}>Get started</button></div><div className="footer-link-column"><strong>Project information</strong><a href="/privacy">Privacy information</a><a href="/terms">Terms of use</a></div></div><div className="footer-bottom"><span>© {new Date().getFullYear()} FarmVeda</span><span>Project demonstration · Synthetic readings are identified in the workspace</span></div></footer>
    </div>
  );
};
