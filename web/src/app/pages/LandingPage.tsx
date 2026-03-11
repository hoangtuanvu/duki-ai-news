import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import { getPricing } from '../../lib/api'
import { useTranslation } from 'react-i18next'
import {
  Eye, RefreshCw, Shield, Link2, PenTool, Radio, Moon, Globe,
  MessageCircle, Bell, KeyRound, Newspaper, Check, ArrowRight,
} from 'lucide-react'

// ─── Static data ──────────────────────────────────────────────

const FEATURE_ICONS = [Eye, RefreshCw, Shield, Link2, PenTool, Radio, Moon, Globe, MessageCircle, Bell, KeyRound]
const FEATURE_KEYS = [
  'unseenFeed', 'multiAngle', 'trustScoring', 'anchorVerification', 'newsforge',
  'smartIngestion', 'darkLight', 'multiLang', 'articleQA', 'aiNotifications', 'googleSignIn',
]

interface Plan {
  id: string
  name: string
  price: number
  features: string[]
}

const DEFAULT_PLANS: Plan[] = [
  { id: 'free', name: 'Free', price: 0, features: ['Unseen-first feed', 'Source health scores', 'Bookmarks & search', '10 AI summaries / month', '5 Q&A questions / month', 'Basic personalization'] },
  { id: 'pro', name: 'Plus', price: 2.99, features: ['Everything in Free', '100 AI summaries / month', '50 Q&A questions / month', 'Multi-angle summaries', 'Advanced personalization', 'NewsForge access'] },
  { id: 'enterprise', name: 'Pro', price: 5.99, features: ['Everything in Plus', '500 AI summaries / month', '200 Q&A questions / month', 'Custom source integration', 'API access', 'Priority support'] },
]

const PLAN_DISPLAY: Record<string, string> = { free: 'Free', pro: 'Plus', enterprise: 'Pro' }

// ─── Component ────────────────────────────────────────────────

export default function LandingPage() {
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const [plans, setPlans] = useState<Plan[]>(DEFAULT_PLANS)

  // Redirect authenticated users straight to the app
  useEffect(() => {
    if (!user) return
    navigate(user.onboarding_completed ? '/' : '/onboarding', { replace: true })
  }, [user, navigate])

  // Fetch live pricing (falls back to DEFAULT_PLANS on error)
  useEffect(() => {
    getPricing()
      .then((d) => {
        if (d?.plans?.length) {
          setPlans(
            d.plans.map((p: any) => ({
              id: p.id,
              name: PLAN_DISPLAY[p.id] ?? p.name,
              price: p.price,
              features: p.features ?? [],
            }))
          )
        }
      })
      .catch(() => {})
  }, [])

  // Scroll-reveal via IntersectionObserver
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>('[data-lp-reveal]')
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('lp-revealed')
            io.unobserve(e.target)
          }
        }),
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [plans]) // re-run after plans so pricing cards are observed

  return (
    <>
      <style>{LP_CSS}</style>

      <div className="lp-root">

        {/* ─────────────── NAV ─────────────── */}
        <nav className="lp-nav">
          <div className="lp-container lp-nav-inner">
            <Link to="/landing" className="lp-logo">
              <div className="lp-logo-icon">
                <Newspaper className="w-5 h-5" style={{ color: 'white' }} />
              </div>
              <span>Duki News</span>
            </Link>
            <div className="lp-nav-links">
              <a href="#features">{t('landing.navFeatures')}</a>
              <a href="#how">{t('landing.navHow')}</a>
              <a href="#pricing">{t('landing.navPricing')}</a>
              <a href="#extension">{t('landing.navExtension')}</a>
              <a href="#newsforge">{t('landing.navNewsforge')}</a>
            </div>
            <div className="lp-nav-right">
              <button
                onClick={() => i18n.changeLanguage(i18n.language === 'vi' ? 'en' : 'vi')}
                className="lp-lang-toggle"
                title={i18n.language === 'vi' ? 'Switch to English' : 'Chuyển sang Tiếng Việt'}
              >
                <Globe className="w-4 h-4" />
                <span>{i18n.language === 'vi' ? 'EN' : 'VI'}</span>
              </button>
              <Link to="/login" className="lp-btn lp-btn-primary lp-nav-cta">
                {t('landing.getStarted')}
              </Link>
            </div>
          </div>
        </nav>

        {/* ─────────────── HERO ─────────────── */}
        <section className="lp-hero">
          <div className="lp-blob lp-blob-1" />
          <div className="lp-blob lp-blob-2" />
          <div className="lp-blob lp-blob-3" />
          <div className="lp-container lp-hero-inner">
            <div>
              <div className="lp-badge">
                <span className="lp-badge-dot" />
                <span>{t('landing.heroBadge')}</span>
              </div>
              <h1 className="lp-hero-h1">
                {t('landing.heroTitle1')}<br />
                <span className="lp-gradient-text">{t('landing.heroTitle2')}</span><br />
                {t('landing.heroTitle3')}
              </h1>
              <p className="lp-hero-sub">
                {t('landing.heroSub')}
              </p>
              <div className="lp-hero-actions">
                <Link to="/login" className="lp-btn lp-btn-primary lp-btn-lg">
                  {t('landing.getStarted')} <ArrowRight className="w-4 h-4" style={{ display: 'inline', marginLeft: 4 }} />
                </Link>
                <a href="#features" className="lp-btn lp-btn-outline lp-btn-lg">{t('landing.seeFeatures')}</a>
              </div>
              <div className="lp-hero-note">
                <span>{t('landing.heroNote1')}</span>
                <span className="lp-dot">·</span>
                <span>{t('landing.heroNote2')}</span>
              </div>
            </div>

            {/* Preview card */}
            <div className="lp-preview-card lp-float">
              <div className="lp-preview-header">
                <span className="lp-preview-source">TechCrunch</span>
                <span className="lp-preview-trust">🛡️ 94%</span>
                <span className="lp-preview-time">2h ago</span>
              </div>
              <h3 className="lp-preview-title">OpenAI Launches New Reasoning Model With Chain-of-Thought</h3>
              <p className="lp-preview-body">The latest model demonstrates significant improvements in multi-step reasoning tasks, outperforming predecessors by 23%…</p>
              <div className="lp-angles">
                <span className="lp-angle lp-angle-active">Summary</span>
                <span className="lp-angle">Context</span>
                <span className="lp-angle">Implications</span>
                <span className="lp-angle">Counterpoint</span>
              </div>
            </div>
          </div>
        </section>

        {/* ─────────────── TRUST BAR ─────────────── */}
        <div className="lp-container">
          <div className="lp-trust-bar">
            {[1,2,3,4,5,6,7,8].map((i) => (
              <span key={i} className="lp-trust-item">{t(`landing.trust${i}`)}</span>
            ))}
          </div>
        </div>

        {/* ─────────────── FEATURES ─────────────── */}
        <section id="features" className="lp-section">
          <div className="lp-container">
            <div className="lp-section-label" data-lp-reveal>{t('landing.featuresLabel')}</div>
            <h2 className="lp-section-title" data-lp-reveal>
              {t('landing.featuresTitle1')}<span className="lp-gradient-text">{t('landing.featuresTitle2')}</span>
            </h2>
            <p className="lp-section-sub" data-lp-reveal>
              {t('landing.featuresSub')}
            </p>
            <div className="lp-features-grid">
              {FEATURE_KEYS.map((key, i) => {
                const Icon = FEATURE_ICONS[i]
                return (
                  <div
                    key={key}
                    className="lp-feature-card lp-card"
                    data-lp-reveal
                    data-lp-delay={String(i % 4)}
                  >
                    <div className="lp-feature-icon">
                      <Icon className="w-5 h-5" />
                    </div>
                    <h3 className="lp-feature-title">{t(`landing.feat.${key}`)}</h3>
                    <p className="lp-feature-desc">{t(`landing.feat.${key}Desc`)}</p>
                    <span className="lp-feature-tag">{t(`landing.feat.${key}Tag`)}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* ─────────────── HOW IT WORKS ─────────────── */}
        <section id="how" className="lp-section lp-section-alt">
          <div className="lp-container">
            <div className="lp-section-center">
              <div className="lp-section-label" data-lp-reveal>{t('landing.howLabel')}</div>
              <h2 className="lp-section-title" data-lp-reveal>{t('landing.howTitle')}</h2>
              <p className="lp-section-sub lp-mx-auto" data-lp-reveal>
                {t('landing.howSub')}
              </p>
            </div>
            <div className="lp-steps">
              {[1, 2, 3].map((i) => (
                <div key={i} className="lp-step lp-card" data-lp-reveal data-lp-delay={String(i - 1)}>
                  <div className="lp-step-num">{i}</div>
                  <h3 className="lp-step-title">{t(`landing.step${i}Title`)}</h3>
                  <p className="lp-step-desc">{t(`landing.step${i}Desc`)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ─────────────── PRICING ─────────────── */}
        <section id="pricing" className="lp-section">
          <div className="lp-container">
            <div className="lp-section-center">
              <div className="lp-section-label" data-lp-reveal>{t('landing.pricingLabel')}</div>
              <h2 className="lp-section-title" data-lp-reveal>
                {t('landing.pricingTitle1')}<span className="lp-gradient-text">{t('landing.pricingTitle2')}</span>{t('landing.pricingTitle3')}
              </h2>
              <p className="lp-section-sub lp-mx-auto" data-lp-reveal>
                {t('landing.pricingSub')}
              </p>
            </div>
            <div className="lp-pricing-grid">
              {plans.map((plan, idx) => {
                const isPopular = idx === 1
                return (
                  <div
                    key={plan.id}
                    className={`lp-pricing-card lp-card${isPopular ? ' lp-pricing-popular' : ''}`}
                    data-lp-reveal
                    data-lp-delay={String(idx)}
                  >
                    {isPopular && <div className="lp-popular-badge">{t('pricing.popular')}</div>}
                    <h3 className="lp-plan-name">{plan.name}</h3>
                    <div className="lp-plan-price">
                      {plan.price === 0 ? '$0' : `$${plan.price}`}
                      {plan.price > 0 && <span className="lp-plan-period">/{t('pricing.month')}</span>}
                    </div>
                    <p className="lp-plan-sub">{plan.price === 0 ? t('landing.foreverFree') : t('landing.billedMonthly')}</p>
                    <ul className="lp-plan-features">
                      {plan.features.map((f) => (
                        <li key={f}>
                          <Check className="w-3.5 h-3.5" style={{ display: 'inline', marginRight: 6, color: 'var(--color-trust-high)', verticalAlign: 'middle' }} />
                          {f}
                        </li>
                      ))}
                    </ul>
                    <Link
                      to="/login"
                      className={`lp-btn lp-btn-block ${isPopular ? 'lp-btn-primary' : 'lp-btn-outline'}`}
                    >
                      {plan.price === 0 ? t('landing.getStarted') : t('landing.upgradeTo', { name: plan.name })}
                    </Link>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* ─────────────── EXTENSION ─────────────── */}
        <section id="extension" className="lp-section lp-section-alt">
          <div className="lp-container lp-two-col">
            <div>
              <div className="lp-section-label" data-lp-reveal>{t('landing.extensionLabel')}</div>
              <h2 className="lp-section-title" data-lp-reveal>
                {t('landing.extensionTitle1')}<br /><span className="lp-gradient-text">{t('landing.extensionTitle2')}</span>
              </h2>
              <p className="lp-section-sub" data-lp-reveal>
                {t('landing.extensionSub')}
              </p>
            </div>
            <div className="lp-preview-card lp-float lp-float-delay" data-lp-reveal>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <div style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--color-trust-high)' }} />
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-text-secondary)' }}>{t('landing.extensionActive')}</span>
                <span style={{ marginLeft: 'auto', fontSize: 11, padding: '2px 8px', borderRadius: 9, background: 'var(--color-ai-accent)', color: 'white', fontWeight: 600 }}>{t('landing.extensionUnseen', { count: 7 })}</span>
              </div>
              {[
                { title: 'AI chip shortage impacts…', source: 'Reuters', trust: '91%', time: '15m ago' },
                { title: 'Fed signals rate pause amid…', source: 'Bloomberg', trust: '88%', time: '1h ago' },
              ].map((a) => (
                <div key={a.title} style={{ border: '1px solid var(--color-border)', borderRadius: 10, padding: '10px 12px', marginBottom: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{a.title}</div>
                  <div style={{ fontSize: 11, color: 'var(--color-text-tertiary)', marginTop: 4 }}>
                    {a.source} · 🛡️ {a.trust} · {a.time}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ─────────────── NEWSFORGE ─────────────── */}
        <section id="newsforge" className="lp-section">
          <div className="lp-container">
            <div className="lp-section-center">
              <div className="lp-section-label" data-lp-reveal>{t('landing.newsforgeLabel')}</div>
              <h2 className="lp-section-title" data-lp-reveal>
                {t('landing.newsforgeTitle1')}<span className="lp-gradient-text">{t('landing.newsforgeTitle2')}</span>
              </h2>
              <p className="lp-section-sub lp-mx-auto" data-lp-reveal>
                {t('landing.newsforgeSub')}
              </p>
            </div>
            <div className="lp-three-col">
              {['📝', '👁️‍🗨️', '🏷️'].map((icon, i) => (
                <div key={i} className="lp-feature-card lp-card" data-lp-reveal data-lp-delay={String(i)}>
                  <div className="lp-feature-icon" style={{ fontSize: 20 }}>{icon}</div>
                  <h3 className="lp-feature-title">{t(`landing.nf${i + 1}Title`)}</h3>
                  <p className="lp-feature-desc">{t(`landing.nf${i + 1}Desc`)}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ─────────────── CTA ─────────────── */}
        <section className="lp-cta">
          <div className="lp-container" data-lp-reveal>
            <div className="lp-section-label" style={{ color: 'rgba(255,255,255,.7)', justifyContent: 'center' }}>
              {t('landing.ctaLabel')}
            </div>
            <h2 className="lp-cta-title">{t('landing.ctaTitle1')}<br />{t('landing.ctaTitle2')}</h2>
            <p className="lp-cta-sub">
              {t('landing.ctaSub')}
            </p>
            <div className="lp-cta-buttons">
              <Link to="/login" className="lp-btn lp-btn-white lp-btn-lg">
                {t('landing.getStarted')} <ArrowRight className="w-4 h-4" style={{ display: 'inline', marginLeft: 4 }} />
              </Link>
            </div>
            <p className="lp-cta-note">{t('landing.ctaNote')}</p>
          </div>
        </section>

        {/* ─────────────── FOOTER ─────────────── */}
        <footer className="lp-footer">
          <div className="lp-container">
            <div className="lp-footer-grid">
              <div>
                <Link to="/landing" className="lp-logo" style={{ marginBottom: 12, display: 'inline-flex' }}>
                  <div className="lp-logo-icon"><Newspaper className="w-5 h-5" style={{ color: 'white' }} /></div>
                  <span>Duki News</span>
                </Link>
                <p className="lp-footer-brand-desc">
                  {t('landing.footerDesc')}
                </p>
              </div>
              <div>
                <p className="lp-footer-col-title">{t('landing.footerProduct')}</p>
                <ul>
                  {[
                    [t('landing.navFeatures'), '#features'],
                    [t('landing.navHow'), '#how'],
                    [t('landing.navPricing'), '#pricing'],
                    [t('landing.navExtension'), '#extension'],
                    [t('landing.navNewsforge'), '#newsforge'],
                  ].map(([label, href]) => (
                    <li key={href}><a href={href}>{label}</a></li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="lp-footer-col-title">{t('landing.footerPlatform')}</p>
                <ul>
                  <li><Link to="/login">{t('landing.footerWebApp')}</Link></li>
                  <li><a href="#">{t('landing.footerChrome')}</a></li>
                  <li><span className="lp-footer-soon">{t('landing.footerIOS')}</span></li>
                  <li><span className="lp-footer-soon">{t('landing.footerAndroid')}</span></li>
                </ul>
              </div>
              <div>
                <p className="lp-footer-col-title">{t('landing.footerCompany')}</p>
                <ul>
                  <li><a href="#">{t('landing.footerAbout')}</a></li>
                  <li><Link to="/privacy">{t('landing.footerPrivacy')}</Link></li>
                  <li><Link to="/terms">{t('landing.footerTerms')}</Link></li>
                  <li><a href="#">{t('landing.footerContact')}</a></li>
                </ul>
              </div>
            </div>
            <div className="lp-footer-bottom">
              <p>{t('landing.footerRights')}</p>
              <div className="lp-footer-bottom-links">
                <Link to="/privacy">{t('landing.privacy')}</Link>
                <Link to="/terms">{t('landing.terms')}</Link>
              </div>
            </div>
          </div>
        </footer>

      </div>
    </>
  )
}

// ─── Scoped CSS ───────────────────────────────────────────────
// All selectors are prefixed with `.lp-` to avoid collisions with the app's
// Layout styles. Variables use the app's existing design tokens so dark mode
// works for free.

const LP_CSS = `
  /* ── Animations ──────────────────────────────────────────── */
  @keyframes lp-float  { 0%,100%{transform:translateY(0)}  50%{transform:translateY(-10px)} }
  @keyframes lp-pulse  { 0%{transform:scale(1);opacity:.6} 100%{transform:scale(1.9);opacity:0} }

  /* ── Root ────────────────────────────────────────────────── */
  .lp-root {
    font-family: var(--font-sans);
    background: var(--color-surface);
    color: var(--color-text-primary);
    min-height: 100vh;
    scroll-behavior: smooth;
  }

  /* ── Gradient text ───────────────────────────────────────── */
  .lp-gradient-text {
    background: linear-gradient(135deg, var(--color-ai-accent), #818CF8);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    background-clip: text;
  }

  /* ── Float & delay ───────────────────────────────────────── */
  .lp-float       { animation: lp-float 6s ease-in-out infinite; }
  .lp-float-delay { animation-delay: 1s; }

  /* ── Scroll reveal ───────────────────────────────────────── */
  [data-lp-reveal] {
    opacity: 0;
    transform: translateY(20px);
    transition: opacity .6s ease, transform .6s ease;
  }
  [data-lp-reveal].lp-revealed { opacity: 1; transform: translateY(0); }
  [data-lp-delay="1"] { transition-delay: .1s; }
  [data-lp-delay="2"] { transition-delay: .2s; }
  [data-lp-delay="3"] { transition-delay: .3s; }

  /* ── Layout helpers ──────────────────────────────────────── */
  .lp-container  { max-width: 1120px; margin: 0 auto; padding: 0 24px; }
  .lp-section-center { text-align: center; }
  .lp-mx-auto    { margin-left: auto; margin-right: auto; }

  /* ── Nav ─────────────────────────────────────────────────── */
  .lp-nav {
    position: fixed; top: 0; left: 0; right: 0; z-index: 100;
    background: color-mix(in srgb, var(--color-surface) 88%, transparent);
    backdrop-filter: blur(20px);
    border-bottom: 1px solid var(--color-border);
  }
  .lp-nav-inner {
    display: flex; align-items: center;
    justify-content: space-between; height: 64px;
  }
  .lp-logo {
    display: inline-flex; align-items: center; gap: 10px;
    text-decoration: none; color: var(--color-text-primary);
    font-weight: 700; font-size: 17px;
  }
  .lp-logo-icon {
    width: 34px; height: 34px; border-radius: 9px; flex-shrink: 0;
    background: linear-gradient(135deg, var(--color-ai-accent), #1D4ED8);
    display: flex; align-items: center; justify-content: center;
  }
  .lp-nav-links { display: flex; gap: 28px; }
  .lp-nav-links a {
    font-size: 14px; font-weight: 500;
    color: var(--color-text-secondary);
    text-decoration: none; transition: color .2s;
  }
  .lp-nav-links a:hover { color: var(--color-ai-accent); }
  .lp-nav-cta { font-size: 13px !important; padding: 8px 18px !important; }
  .lp-nav-right { display: flex; align-items: center; gap: 12px; }
  .lp-lang-toggle {
    display: inline-flex; align-items: center; gap: 4px;
    background: transparent; border: 1px solid var(--color-border);
    border-radius: 6px; padding: 6px 10px; font-size: 13px; font-weight: 500;
    color: var(--color-text-secondary); cursor: pointer; transition: color .2s, border-color .2s;
  }
  .lp-lang-toggle:hover { color: var(--color-ai-accent); border-color: var(--color-ai-accent); }

  /* ── Buttons ─────────────────────────────────────────────── */
  .lp-btn {
    display: inline-flex; align-items: center; justify-content: center;
    gap: 6px; padding: 10px 20px; font-size: 14px; font-weight: 600;
    border-radius: 9999px; cursor: pointer; text-decoration: none;
    border: none; transition: filter .2s, transform .2s, border-color .2s, color .2s;
  }
  .lp-btn-primary {
    background: linear-gradient(135deg, var(--color-ai-accent), #1D4ED8);
    color: white;
    box-shadow: 0 4px 12px color-mix(in srgb, var(--color-ai-accent) 40%, transparent);
  }
  .lp-btn-primary:hover { filter: brightness(1.08); transform: translateY(-1px); }
  .lp-btn-outline {
    background: var(--color-surface-card);
    border: 1.5px solid var(--color-border);
    color: var(--color-text-primary);
  }
  .lp-btn-outline:hover { border-color: var(--color-ai-accent); color: var(--color-ai-accent); }
  .lp-btn-white { background: white; color: var(--color-ai-accent); font-weight: 700; }
  .lp-btn-white:hover { filter: brightness(.96); transform: translateY(-1px); }
  .lp-btn-lg   { padding: 13px 28px !important; font-size: 15px !important; }
  .lp-btn-block { display: flex; width: 100%; margin-top: 20px; }

  /* ── Sections ────────────────────────────────────────────── */
  .lp-section     { padding: 100px 0; }
  .lp-section-alt { background: var(--color-surface-elevated); }
  .lp-section-label {
    display: inline-flex; align-items: center; gap: 8px;
    font-size: 13px; font-weight: 600; color: var(--color-ai-accent);
    text-transform: uppercase; letter-spacing: .06em; margin-bottom: 12px;
  }
  .lp-section-title {
    font-size: clamp(28px, 4vw, 44px); font-weight: 800;
    line-height: 1.15; letter-spacing: -.02em; margin-bottom: 16px;
  }
  .lp-section-sub {
    font-size: 16px; color: var(--color-text-secondary);
    max-width: 560px; line-height: 1.65;
  }

  /* ── Hero ────────────────────────────────────────────────── */
  .lp-hero {
    padding: 140px 0 100px;
    position: relative; overflow: hidden;
  }
  .lp-blob {
    position: absolute; border-radius: 50%;
    filter: blur(80px); opacity: .12; pointer-events: none;
  }
  .lp-blob-1 { width:500px;height:500px;background:var(--color-ai-accent);top:-100px;right:-100px;animation:lp-float 8s ease-in-out infinite; }
  .lp-blob-2 { width:400px;height:400px;background:#818CF8;bottom:-80px;left:-80px;animation:lp-float 10s ease-in-out infinite 2s; }
  .lp-blob-3 { width:300px;height:300px;background:var(--color-trust-high);top:40%;left:50%;animation:lp-float 12s ease-in-out infinite 4s; }
  .lp-hero-inner {
    position: relative;
    display: grid; grid-template-columns: 1fr 1fr;
    gap: 60px; align-items: center;
  }
  .lp-badge {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 6px 16px 6px 10px;
    background: color-mix(in srgb, var(--color-ai-accent) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-ai-accent) 20%, transparent);
    border-radius: 9999px; font-size: 13px; font-weight: 500;
    color: var(--color-ai-accent); margin-bottom: 20px;
  }
  .lp-badge-dot {
    width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0;
    background: var(--color-ai-accent); position: relative; display: inline-block;
  }
  .lp-badge-dot::after {
    content: ''; position: absolute; inset: -3px; border-radius: 50%;
    background: var(--color-ai-accent); animation: lp-pulse 2s ease-out infinite;
  }
  .lp-hero-h1 {
    font-size: clamp(36px, 5vw, 56px); font-weight: 800;
    line-height: 1.1; letter-spacing: -.03em; margin-bottom: 20px;
  }
  .lp-hero-sub {
    font-size: 17px; color: var(--color-text-secondary);
    max-width: 460px; margin-bottom: 32px; line-height: 1.65;
  }
  .lp-hero-actions { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 24px; }
  .lp-hero-note {
    display: flex; align-items: center; gap: 10px;
    font-size: 13px; color: var(--color-text-tertiary);
  }
  .lp-dot { color: var(--color-border); }

  /* ── Preview card ────────────────────────────────────────── */
  .lp-preview-card {
    background: var(--color-surface-card);
    border: 1px solid var(--color-border);
    border-radius: 20px; padding: 28px;
    box-shadow: 0 12px 40px rgba(0,0,0,.1);
  }
  .lp-preview-header { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; }
  .lp-preview-source {
    font-size: 11px; font-weight: 600; color: var(--color-ai-accent);
    text-transform: uppercase; letter-spacing: .04em;
  }
  .lp-preview-trust {
    font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 4px;
    background: color-mix(in srgb, var(--color-trust-high) 15%, transparent);
    color: var(--color-trust-high);
  }
  .lp-preview-time  { font-size: 11px; color: var(--color-text-tertiary); margin-left: auto; }
  .lp-preview-title { font-size: 17px; font-weight: 700; line-height: 1.3; margin-bottom: 10px; }
  .lp-preview-body  { font-size: 13px; color: var(--color-text-secondary); line-height: 1.6; margin-bottom: 14px; }
  .lp-angles        { display: flex; gap: 6px; flex-wrap: wrap; }
  .lp-angle {
    font-size: 11px; font-weight: 500; padding: 4px 12px; border-radius: 9999px;
    background: var(--color-surface); color: var(--color-text-secondary);
    border: 1px solid var(--color-border);
  }
  .lp-angle-active {
    background: color-mix(in srgb, var(--color-ai-accent) 10%, transparent);
    color: var(--color-ai-accent);
    border-color: color-mix(in srgb, var(--color-ai-accent) 25%, transparent);
  }

  /* ── Trust bar ───────────────────────────────────────────── */
  .lp-trust-bar {
    display: flex; justify-content: center; flex-wrap: wrap; gap: 20px;
    padding: 32px 0;
    border-top: 1px solid var(--color-border);
    border-bottom: 1px solid var(--color-border);
  }
  .lp-trust-item { font-size: 13px; font-weight: 500; color: var(--color-text-secondary); }

  /* ── Card hover ──────────────────────────────────────────── */
  .lp-card { transition: border-color .25s, box-shadow .25s, transform .25s; }
  .lp-card:hover {
    border-color: color-mix(in srgb, var(--color-ai-accent) 60%, transparent) !important;
    box-shadow: 0 8px 24px rgba(0,0,0,.08);
    transform: translateY(-2px);
  }

  /* ── Feature grid ────────────────────────────────────────── */
  .lp-features-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(270px, 1fr));
    gap: 18px; margin-top: 48px;
  }
  .lp-feature-card {
    background: var(--color-surface-card);
    border: 1px solid var(--color-border);
    border-radius: 16px; padding: 24px;
  }
  .lp-feature-icon {
    width: 42px; height: 42px; border-radius: 10px;
    background: color-mix(in srgb, var(--color-ai-accent) 10%, transparent);
    color: var(--color-ai-accent);
    display: flex; align-items: center; justify-content: center;
    margin-bottom: 14px;
  }
  .lp-feature-title { font-size: 15px; font-weight: 700; margin-bottom: 8px; }
  .lp-feature-desc  { font-size: 13px; color: var(--color-text-secondary); line-height: 1.6; }
  .lp-feature-tag {
    display: inline-block; margin-top: 10px;
    font-size: 11px; font-weight: 500; color: var(--color-ai-accent);
    background: color-mix(in srgb, var(--color-ai-accent) 10%, transparent);
    padding: 3px 10px; border-radius: 9999px;
  }

  /* ── Steps ───────────────────────────────────────────────── */
  .lp-steps {
    display: grid; grid-template-columns: repeat(3, 1fr);
    gap: 28px; margin-top: 48px;
  }
  .lp-step {
    text-align: center; padding: 28px 20px;
    background: var(--color-surface-card);
    border: 1px solid var(--color-border);
    border-radius: 16px;
  }
  .lp-step-num {
    width: 44px; height: 44px; border-radius: 50%;
    background: linear-gradient(135deg, var(--color-ai-accent), #1D4ED8);
    color: white; display: flex; align-items: center; justify-content: center;
    font-size: 17px; font-weight: 700; margin: 0 auto 14px;
  }
  .lp-step-title { font-size: 15px; font-weight: 700; margin-bottom: 8px; }
  .lp-step-desc  { font-size: 13px; color: var(--color-text-secondary); line-height: 1.6; }

  /* ── Two / Three col ─────────────────────────────────────── */
  .lp-two-col   { display: grid; grid-template-columns: 1fr 1fr; gap: 60px; align-items: center; }
  .lp-three-col { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 48px; }

  /* ── Pricing ─────────────────────────────────────────────── */
  .lp-pricing-grid {
    display: grid; grid-template-columns: repeat(3, 1fr);
    gap: 18px; margin-top: 48px;
  }
  .lp-pricing-card {
    background: var(--color-surface-card);
    border: 1px solid var(--color-border);
    border-radius: 20px; padding: 28px;
    position: relative; text-align: center;
  }
  .lp-pricing-popular {
    border-color: var(--color-ai-accent) !important;
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-ai-accent) 15%, transparent);
  }
  .lp-popular-badge {
    position: absolute; top: -12px; left: 50%; transform: translateX(-50%);
    background: var(--color-ai-accent); color: white;
    font-size: 11px; font-weight: 600; padding: 4px 16px; border-radius: 9999px;
  }
  .lp-plan-name    { font-size: 20px; font-weight: 700; margin-bottom: 4px; }
  .lp-plan-price   { font-size: 40px; font-weight: 800; line-height: 1.1; margin: 10px 0 4px; }
  .lp-plan-period  { font-size: 14px; font-weight: 400; color: var(--color-text-tertiary); }
  .lp-plan-sub     { font-size: 12px; color: var(--color-text-tertiary); margin-bottom: 20px; }
  .lp-plan-features {
    list-style: none; text-align: left;
    font-size: 13px; color: var(--color-text-secondary); line-height: 2.2;
  }

  /* ── CTA section ─────────────────────────────────────────── */
  .lp-cta {
    background: linear-gradient(135deg, var(--color-ai-accent), #1D4ED8);
    color: white; text-align: center; padding: 100px 0;
  }
  .lp-cta-title {
    font-size: clamp(28px, 4vw, 44px); font-weight: 800;
    line-height: 1.15; margin-bottom: 16px;
  }
  .lp-cta-sub {
    font-size: 16px; opacity: .85; max-width: 500px;
    margin: 0 auto 32px; line-height: 1.65;
  }
  .lp-cta-buttons { display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; }
  .lp-cta-note    { margin-top: 16px; font-size: 12px; opacity: .6; }

  /* ── Footer ──────────────────────────────────────────────── */
  .lp-footer { background: var(--color-surface-card); border-top: 1px solid var(--color-border); padding: 60px 0 32px; }
  .lp-footer-grid {
    display: grid; grid-template-columns: 2fr 1fr 1fr 1fr;
    gap: 40px; margin-bottom: 40px;
  }
  .lp-footer-brand-desc { font-size: 13px; color: var(--color-text-secondary); max-width: 260px; margin-top: 8px; }
  .lp-footer-col-title {
    font-size: 12px; font-weight: 600; text-transform: uppercase;
    letter-spacing: .06em; color: var(--color-text-tertiary); margin-bottom: 14px;
  }
  .lp-footer-grid li  { margin-bottom: 8px; }
  .lp-footer-grid ul  { list-style: none; }
  .lp-footer-grid a   { font-size: 13px; color: var(--color-text-secondary); text-decoration: none; transition: color .2s; }
  .lp-footer-grid a:hover { color: var(--color-ai-accent); }
  .lp-footer-soon     { font-size: 13px; color: var(--color-text-tertiary); }
  .lp-footer-bottom {
    display: flex; justify-content: space-between; align-items: center;
    padding-top: 24px; border-top: 1px solid var(--color-border);
    font-size: 12px; color: var(--color-text-tertiary);
  }
  .lp-footer-bottom-links { display: flex; gap: 20px; }
  .lp-footer-bottom-links a { color: var(--color-text-tertiary); text-decoration: none; }
  .lp-footer-bottom-links a:hover { color: var(--color-ai-accent); }

  /* ── Responsive ──────────────────────────────────────────── */
  @media (max-width: 900px) {
    .lp-pricing-grid, .lp-three-col { grid-template-columns: 1fr 1fr; }
  }
  @media (max-width: 768px) {
    .lp-nav-links   { display: none; }
    .lp-hero-inner  { grid-template-columns: 1fr; text-align: center; }
    .lp-hero-sub    { max-width: 100%; }
    .lp-hero-actions { justify-content: center; }
    .lp-hero-note   { justify-content: center; }
    .lp-steps, .lp-pricing-grid, .lp-three-col, .lp-two-col { grid-template-columns: 1fr; }
    .lp-footer-grid { grid-template-columns: 1fr 1fr; gap: 28px; }
    .lp-footer-bottom { flex-direction: column; gap: 12px; text-align: center; }
  }
`
