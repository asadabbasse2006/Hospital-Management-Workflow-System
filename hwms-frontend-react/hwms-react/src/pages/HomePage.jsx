import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { PUBLIC_SITE_CONTENT } from "../content/publicSiteContent";

export default function HomePage() {
  const { user, status, reason, refresh, clearReason } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  const { brand, navLinks, hero, about, services, contact, footer } = PUBLIC_SITE_CONTENT;

  useEffect(() => {
    document.title = `${brand.name} | ${brand.tagline}`;
  }, [brand.name, brand.tagline]);

  // Silently restore an existing server-side session when opening "/" in a fresh tab
  // so authenticated staff are routed directly to their role-specific dashboard.
  useEffect(() => {
    if (status === "unknown") {
      refresh?.();
    }
  }, [status, refresh]);

  // Clear transient logout state once the user has landed back on the public homepage.
  useEffect(() => {
    if (!user && reason === "logout") {
      clearReason?.();
    }
  }, [user, reason, clearReason]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  function closeMobileMenu() {
    setMenuOpen(false);
  }

  return (
    <div className="public-site" id="home">
      <a href="#public-main" className="skip-link">
        Skip to main content
      </a>

      <header className="public-header">
        <div className="public-container public-header-inner">
          <a href="#home" className="public-brand" onClick={closeMobileMenu}>
            <span className="brand-logo" aria-hidden="true">
              <i className="bi bi-heart-pulse" />
            </span>
            <span className="public-brand-text">
              <strong>{brand.name}</strong>
              <small>{brand.tagline}</small>
            </span>
          </a>

          <nav
            id="public-nav-menu"
            className={`public-nav${menuOpen ? " open" : ""}`}
            aria-label="Primary navigation"
          >
            {navLinks.map((item) => (
              <a
                key={item.id}
                href={item.href}
                className="public-nav-link"
                onClick={closeMobileMenu}
              >
                {item.label}
              </a>
            ))}
            <Link
              to="/login"
              className="btn btn-primary public-nav-login-mobile"
              onClick={closeMobileMenu}
            >
              <i className="bi bi-box-arrow-in-right" aria-hidden="true" />
              <span>Login</span>
            </Link>
          </nav>

          <div className="public-header-actions">
            <Link to="/login" className="btn btn-primary public-login-btn">
              <i className="bi bi-box-arrow-in-right" aria-hidden="true" />
              <span>Login</span>
            </Link>
            <button
              type="button"
              className="icon-btn public-menu-btn"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={menuOpen}
              aria-controls="public-nav-menu"
            >
              <i className={`bi ${menuOpen ? "bi-x-lg" : "bi-list"}`} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main id="public-main">
        {/* Hero Section */}
        <section className="public-hero-section" aria-labelledby="public-hero-heading">
          <div className="public-container public-hero-grid">
            <div className="public-hero-copy">
              <span className="badge badge-info public-eyebrow">
                <i className="bi bi-hospital" aria-hidden="true" /> {hero.badge}
              </span>
              <h1 id="public-hero-heading">{hero.heading}</h1>
              <p className="public-lead">{hero.introduction}</p>

              <div className="public-hero-actions">
                <a href="#services" className="btn btn-primary">
                  <i className="bi bi-clipboard2-pulse" aria-hidden="true" />
                  <span>Explore Services</span>
                </a>
                <a href="#contact" className="btn btn-light">
                  <i className="bi bi-telephone" aria-hidden="true" />
                  <span>Contact Information</span>
                </a>
              </div>

              <div className="public-hero-highlights">
                {hero.highlights.map((item) => (
                  <div key={item.title} className="public-highlight-item">
                    <span className="public-highlight-icon" aria-hidden="true">
                      <i className={`bi ${item.icon}`} />
                    </span>
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="public-hero-visual">
              <div className="public-visual-frame">
                <img
                  src={hero.imageSrc}
                  alt={hero.imageAlt}
                  className="public-hero-img"
                />
              </div>
            </div>
          </div>
        </section>

        {/* About Section */}
        <section id="about" className="public-section public-section-alt" aria-labelledby="public-about-heading">
          <div className="public-container">
            <div className="public-section-header">
              <span className="public-kicker">{about.eyebrow}</span>
              <h2 id="public-about-heading">{about.heading}</h2>
              <p>{about.summary}</p>
            </div>

            <div className="public-pillars-grid">
              {about.pillars.map((pillar) => (
                <article key={pillar.title} className="card public-feature-card">
                  <span className="stat-icon" aria-hidden="true">
                    <i className={`bi ${pillar.icon}`} />
                  </span>
                  <h3>{pillar.title}</h3>
                  <p>{pillar.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Healthcare Services Section */}
        <section id="services" className="public-section" aria-labelledby="public-services-heading">
          <div className="public-container">
            <div className="public-section-header">
              <span className="public-kicker">{services.eyebrow}</span>
              <h2 id="public-services-heading">{services.heading}</h2>
              <p>{services.subtitle}</p>
            </div>

            <div className="public-services-grid">
              {services.items.map((service) => (
                <article key={service.title} className="card public-service-card">
                  <div className="public-service-head">
                    <span className="stat-icon" aria-hidden="true">
                      <i className={`bi ${service.icon}`} />
                    </span>
                    <h3>{service.title}</h3>
                  </div>
                  <p>{service.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Contact Information Section */}
        <section id="contact" className="public-section public-section-alt" aria-labelledby="public-contact-heading">
          <div className="public-container">
            <div className="public-section-header">
              <span className="public-kicker">{contact.eyebrow}</span>
              <h2 id="public-contact-heading">{contact.heading}</h2>
              <p>{contact.subtitle}</p>
            </div>

            <div className="public-contact-grid">
              {contact.cards.map((item) => (
                <article key={item.label} className="card public-contact-card">
                  <span className="stat-icon" aria-hidden="true">
                    <i className={`bi ${item.icon}`} />
                  </span>
                  <div>
                    <span className="public-contact-label">{item.label}</span>
                    <strong className="public-contact-value">{item.value}</strong>
                    <p className="public-contact-note">{item.note}</p>
                  </div>
                </article>
              ))}
            </div>

            <div className="public-emergency-banner" role="note">
              <i className="bi bi-info-circle" aria-hidden="true" />
              <p>{contact.emergencyNote}</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="public-footer">
        <div className="public-container public-footer-inner">
          <div className="public-footer-brand">
            <div className="public-brand">
              <span className="brand-logo" aria-hidden="true">
                <i className="bi bi-heart-pulse" />
              </span>
              <span className="public-brand-text">
                <strong>{brand.name}</strong>
                <small>{brand.systemLabel}</small>
              </span>
            </div>
            <p className="public-footer-note">{footer.notice}</p>
          </div>

          <nav className="public-footer-links" aria-label="Footer navigation">
            {navLinks.map((item) => (
              <a key={item.id} href={item.href}>
                {item.label}
              </a>
            ))}
            <Link to="/login">Staff Login</Link>
          </nav>
        </div>

        <div className="public-container public-footer-bottom">
          <small>
            &copy; {new Date().getFullYear()} {brand.name} &middot; {brand.systemLabel}
          </small>
        </div>
      </footer>
    </div>
  );
}
