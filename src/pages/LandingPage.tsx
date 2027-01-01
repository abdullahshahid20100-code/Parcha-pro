import { Link } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo.tsx';
import { FloatingStudyChat } from '../components/FloatingStudyChat.tsx';
import { PlansGrid } from '../components/PlansGrid.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-slate-900">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <Link to="/" className="shrink-0">
            <BrandLogo showSubtitle />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <Link to="/notes" className="text-[#14532D] font-semibold hover:text-[#166534] transition-colors whitespace-nowrap shrink-0">
              Notes
            </Link>
            <a href="#features" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#workflow" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#plans" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Plans
            </a>
            <a href="#languages" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Languages
            </a>
          </nav>

          <div className="shrink-0">
            <Link
              to={user ? '/dashboard' : '/login'}
              className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Paper Builder' : 'Sign In'}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Split */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-20 lg:pt-20 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
          <div className="lg:col-span-6 space-y-6">
            <p className="text-xs font-semibold tracking-wide text-[#14532D] uppercase">
              For Schools and Academies in Pakistan
            </p>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12] [text-wrap:balance]">
              Generate print-ready English and Urdu exam papers in minutes.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed max-w-xl">
              Manage your curriculum bank across Classes, Subjects, and Chapters. Auto-generate
              non-repeating papers with MCQs, Short, Long, and Grammar sections, apply your school
              branding, and print clean A4 sheets with optional answer keys.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {user ? (
                <>
                  <Link
                    to="/dashboard"
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Go to Paper Builder</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    to="/notes"
                    className="inline-flex items-center px-5 py-3 text-sm font-semibold text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Chapter Notes
                  </Link>
                  <Link
                    to="/saved-papers"
                    className="inline-flex items-center px-5 py-3 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    View Saved Papers
                  </Link>
                </>
              ) : (
                <>
                  <Link
                    to="/login?mode=signup"
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#14532D] rounded-md hover:bg-[#166534] transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Create Account</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    to="/notes"
                    className="inline-flex items-center px-5 py-3 text-sm font-semibold text-[#14532D] bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    Chapter Notes
                  </Link>
                  <Link
                    to="/login"
                    className="inline-flex items-center px-5 py-3 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    Sign In
                  </Link>
                </>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#14532D]" />
                English &amp; Urdu RTL (Nastaliq)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#14532D]" />
                CSV &amp; JSON bulk import
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#14532D]" />
                Live A4 print &amp; PDF export
              </span>
            </div>

            <p className="text-xs text-slate-500">
              Made by{' '}
              <span className="font-semibold text-[#14532D]">Abdullah Shahid</span>
            </p>
          </div>

          {/* Typographic A4 Paper Format Specimen */}
          <div className="lg:col-span-6">
            <div className="bg-white border border-slate-200 rounded-md p-6 sm:p-8 shadow-sm font-paper-en text-black">
              <div className="border-b-2 border-black pb-3 text-center">
                <div className="flex items-center justify-center gap-2.5 mb-1.5">
                  <img
                    src="/default_school_logo.png"
                    alt="The Abdullah School System"
                    className="w-10 h-10 object-contain"
                  />
                  <p className="text-lg font-bold tracking-tight uppercase">
                    The Abdullah School System
                  </p>
                </div>
                <p className="text-[11px] text-neutral-700 mt-0.5">
                  Excellence in Education · Examination Department
                </p>
                <p className="text-xs font-bold uppercase tracking-wide mt-2 pt-2 border-t border-black">
                  First Term Examination — Layout Specimen
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-[11px] border-b border-black py-1.5">
                <span><strong>Class:</strong> 10th</span>
                <span className="text-center"><strong>Subject:</strong> Urdu / English</span>
                <span className="text-right tabular-nums"><strong>Marks:</strong> 50</span>
              </div>
              <div className="mt-4 space-y-4 text-xs">
                <div>
                  <div className="flex justify-between font-bold border-b border-black pb-0.5 mb-2">
                    <span>Q1. MCQs (Objective)</span>
                    <span className="tabular-nums">[10 Marks]</span>
                  </div>
                  <p>1. Choose the correct verb form: She _____ to school daily.</p>
                  <div className="grid grid-cols-4 gap-2 mt-1 text-[11px] text-neutral-800">
                    <span>(A) go</span>
                    <span>(B) goes</span>
                    <span>(C) going</span>
                    <span>(D) gone</span>
                  </div>
                </div>
                <div dir="rtl" className="text-right">
                  <div className="flex justify-between font-bold border-b border-black pb-0.5 mb-2 font-urdu text-sm leading-[2]">
                    <span>سوال نمبر 2: اردو قواعد و مختصر سوالات</span>
                    <span className="tabular-nums font-paper-en text-xs">[10]</span>
                  </div>
                  <p className="font-urdu text-[13px] leading-[2.3]">
                    ۱۔ درج ذیل محاورات کو اپنے جملوں میں استعمال کریں: آنکھوں کا تارا، دل باغ باغ ہونا۔
                  </p>
                </div>
                <div>
                  <div className="flex justify-between font-bold border-b border-black pb-0.5 mb-2">
                    <span>Q3. Answer Key Toggle</span>
                    <span className="tabular-nums">Page 2</span>
                  </div>
                  <p className="text-[11px] text-neutral-600 italic">
                    Toggle answer key printing directly before exporting to PDF.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Band */}
      <section id="features" className="bg-white border-t border-b border-slate-200 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Built for real examination offices.
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Every class, subject, chapter, question, school logo, and saved paper persists in a
              live, role-protected cloud database.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-10 gap-y-10">
            <div className="border-t border-slate-200 pt-5">
              <h3 className="text-base font-semibold text-slate-900">01. Role-Based Admin Bank</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Administrators manage Classes, Subjects, Chapters, and Question Bank entries across
                MCQs, Short, Long, English Grammar, and Urdu Grammar, including bulk CSV and JSON
                imports.
              </p>
            </div>
            <div className="border-t border-slate-200 pt-5">
              <h3 className="text-base font-semibold text-slate-900">02. Non-Repeating Auto Generator</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Specify chapter selections and counts per section. Auto Generate randomly selects
                matching items while excluding the previous generation&apos;s IDs so every new
                paper is fresh.
              </p>
            </div>
            <div className="border-t border-slate-200 pt-5">
              <h3 className="text-base font-semibold text-slate-900">03. Custom Branding &amp; A4 Print</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Upload your school or academy logo once and automatically stamp it onto every paper
                header alongside address, phone, date, time allowed, total marks, and answer key.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow Section */}
      <section id="workflow" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-5">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              From syllabus selection to printable PDF in four steps.
            </h2>
          </div>
          <div className="lg:col-span-7 divide-y divide-slate-200 border-t border-b border-slate-200">
            {[
              { step: '1', title: 'Configure Class & Chapters', desc: 'Pick one or multiple chapters under any active class and subject.' },
              { step: '2', title: 'Auto Generate or Pick Manually', desc: 'Generate a balanced paper automatically, or select questions one by one and add custom teacher questions.' },
              { step: '3', title: 'Reorder, Swap & Adjust Marks', desc: 'Swap any question with another matching bank item, move sections up or down, and verify total marks.' },
              { step: '4', title: 'Save & Print A4 Sheet', desc: 'Save papers to your history for later reprinting, toggle the answer key, and print directly to PDF.' },
            ].map((item) => (
              <div key={item.step} className="py-5 flex items-baseline gap-6">
                <span className="font-mono text-xs font-semibold text-[#14532D] tabular-nums w-6 shrink-0">
                  0{item.step}
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                  <p className="text-sm text-slate-600 mt-1">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Plans & Pricing Section */}
      <section id="plans" className="bg-slate-50 border-t border-slate-200 py-16 lg:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-wide text-[#14532D] uppercase">
              Simple Monthly Plans
            </p>
            <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Choose the plan that fits your school or academy.
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Start free with 5 papers daily for 30 days. Click any paid plan to pay via JazzCash and
              send your screenshot on WhatsApp for quick activation.
            </p>
          </div>
          <PlansGrid ctaTo={user ? '/plans' : '/login?mode=signup'} />
        </div>
      </section>

      {/* Bilingual Support Strip */}
      <section id="languages" className="bg-white border-t border-slate-200 py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-1">
            <h3 className="text-lg font-semibold text-slate-900">
              Native English, Urdu (RTL), and Bilingual Rendering
            </h3>
            <p className="text-sm text-slate-600">
              Powered by Noto Nastaliq Urdu typography with automatic right-to-left option labels and
              generous line spacing for print legibility.
            </p>
          </div>
          <p dir="rtl" className="font-urdu text-xl text-[#14532D] leading-[2.2] shrink-0">
            انگریزی اور اردو امتحانی پرچہ جات کا جدید نظام
          </p>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-[#F8F9FA] py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>ParchaPro · Built for Pakistani Schools &amp; Academies</span>
          <span className="text-slate-600">
            Made by{' '}
            <strong className="font-semibold text-[#14532D]">Abdullah Shahid</strong>
          </span>
          <Link to="/login" className="hover:text-slate-900 transition-colors">
            Open Paper Builder
          </Link>
        </div>
      </footer>
      <FloatingStudyChat />
    </div>
  );
}
