import React, { useEffect } from 'react';
import { ArrowLeft, Sprout } from 'lucide-react';

type InfoPageKind = 'privacy' | 'terms' | 'not-found';

const content: Record<Exclude<InfoPageKind, 'not-found'>, { title: string; description: string[] }> = {
  privacy: {
    title: 'Privacy information',
    description: [
      'FarmVeda is an educational project demonstration. Account and farm information submitted while using the connected application is handled by its configured backend.',
      'The browser also uses local storage and IndexedDB for session preferences and offline application data. Avoid entering sensitive personal or operational information into this demo.',
      'Bundled historical readings are synthetic demonstration data and are not measurements from real farms.',
    ],
  },
  terms: {
    title: 'Terms of use',
    description: [
      'FarmVeda is provided as an educational prototype. It is not a commercial agricultural service.',
      'Historical demo readings are synthetic. Irrigation suggestions are experimental and advisory, are not validated predictions, and do not operate pumps or other equipment.',
      'Use your own judgment and appropriate local expertise when making real agricultural or irrigation decisions.',
    ],
  },
};

export const InfoPage: React.FC<{ kind: InfoPageKind }> = ({ kind }) => {
  const page = kind === 'not-found' ? undefined : content[kind];
  const title = page?.title || 'Page not found';

  useEffect(() => {
    document.title = `${title} · FarmVeda`;
    return () => { document.title = 'FarmVeda — Smart Farming. Smarter Living.'; };
  }, [title]);

  return (
    <main className="public-site info-page">
      <a className="landing-skip-link" href="#info-content">Skip to content</a>
      <header className="info-header">
        <a className="landing-brand" href="/" aria-label="FarmVeda home">
          <span className="brand-mark" aria-hidden="true"><Sprout size={19} /></span>
          <span>Farm<span>Veda</span></span>
        </a>
        <a className="text-link" href="/"><ArrowLeft size={16} /> Back to FarmVeda</a>
      </header>
      <section className="info-content" id="info-content">
        <span className="landing-section-kicker">FarmVeda · Project information</span>
        <h1>{title}</h1>
        {page ? page.description.map((paragraph) => <p key={paragraph}>{paragraph}</p>) : <p>The page you requested is not part of FarmVeda. Return to the home page to continue.</p>}
        <a className="landing-primary-button" href="/">Return home <ArrowLeft size={16} /></a>
      </section>
    </main>
  );
};
