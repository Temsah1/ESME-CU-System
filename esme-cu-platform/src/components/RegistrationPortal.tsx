import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Send, Loader2, ShieldCheck, MailCheck, LogIn } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useToast, easings } from '../motion';
import { Split } from '../lib/motion/components';
import { initRevealSystem, refreshReveals } from '../lib/motion/reveal';
import { useAuth } from '../auth/AuthProvider';
import { PasswordChecklist } from './LoginScreen';
import { ThemeToggle } from './ThemeToggle';
import { FileUpload } from './ui/FileUpload';
import { COMMITTEE_MEMBERSHIP_CHOICES } from '../data/referenceContent';
import { registrationCommitteeOptions } from '../domain/committees';
import {
  passwordChecks,
  resolveCommitteeAnswer,
  validateRegistration,
  type RegistrationFieldSpec,
  type RegistrationInput,
} from '../domain/registration';

interface RegistrationPortalProps {
  onBackToHome: () => void;
  onNavigateToLogin: () => void;
  /** Opens the workspace. Offered only when a valid session already exists. */
  onEnterWorkspace: () => void;
}

type FieldErrorKey = keyof RegistrationInput;

/** The account trio is asked on every schema, so the progress count always includes it. */
const ACCOUNT_FIELDS = ['username', 'password', 'confirmPassword'] as const;

/** One validation message, under the control it belongs to. The wrapper unrolls it (§2.8). */
const FieldErrorNote: React.FC<{ id: string; message?: string }> = ({ id, message }) =>
  message ? (
    <div className="reg-error-wrap">
      <p id={`${id}-error`} className="reg-error text-micro font-bold text-danger">
        {message}
      </p>
    </div>
  ) : null;

export const RegistrationPortal: React.FC<RegistrationPortalProps> = ({
  onBackToHome,
  onNavigateToLogin,
  onEnterWorkspace
}) => {
  const { committees, formFields, submitApplication } = useApp();
  const { toast } = useToast();
  const { register, status, identity } = useAuth();

  const [submitted, setSubmitted] = useState(false);
  const [receipt, setReceipt] = useState<{ reference: string; emailVerificationRequired: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [cvUpload, setCvUpload] = useState<{ name: string; path: string } | null>(null);
  const [account, setAccount] = useState({ username: '', password: '', confirmPassword: '' });
  const [formData, setFormData] = useState<Record<string, any>>({
    fullName: '',
    universityEmail: '',
    studentId: '',
    academicYear: '',
    department: '',
    phone: '',
    committeeMembership: '',
    preferredCommitteeId: '',
    secondCommitteePreferenceId: '',
    technicalSkills: '',
    previousExperience: '',
    motivation: '',
    availabilityHours: '',
    agreedToPolicies: false
  });

  const passwordChecksView = useMemo(() => passwordChecks(account.password), [account.password]);

  /**
   * `validateRegistration()` answers per *input*, the form renders per *control*, and three of the
   * names differ. One refusal used to be printed in a banner and the rest were thrown away, so an
   * applicant who fixed the first problem learned about the second only on the next click.
   */
  const ERROR_KEY_FOR_CONTROL: Record<string, FieldErrorKey> = {
    universityEmail: 'email',
    agreedToPolicies: 'acceptedPolicies',
  };
  const errorKeyFor = (control: string): FieldErrorKey =>
    ERROR_KEY_FOR_CONTROL[control] ?? (control as FieldErrorKey);

  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldErrorKey, string>>>({});

  const errorFor = (control: string) => fieldErrors[errorKeyFor(control)];

  /** Typing into a field is the signal that its complaint was read; the message goes with it. */
  const clearError = (control: string) => {
    const key = errorKeyFor(control);
    setFieldErrors((prev) => (prev[key] === undefined ? prev : { ...prev, [key]: undefined }));
  };

  const handleChange = (name: string, value: any) => {
    setFormData(prev => ({ ...prev, [name]: value }));
    clearError(name);
  };

  /**
   * A field the schema switched off was never asked, so it contributes nothing to the record.
   * The questionnaire used to arrive prefilled — "Sophomore", "Metallurgical & Materials
   * Engineering", a second committee the applicant never chose — and every screen downstream read
   * that as an answer. Absence is the honest value.
   */
  const answer = (name: string): string | undefined =>
    formFields.some((f) => f.enabled && f.name === name) ? formData[name] || undefined : undefined;

  /**
   * The committees an applicant may name are the rows the homepage publishes, narrowed by the rules
   * in `registrationCommitteeOptions` — an archived committee is history and a committee kept off
   * the public site is not a place a stranger is sent. This keeps no copy of a committee name, so
   * adding or renaming one on the homepage adds or renames it here on the next load.
   */
  const openCommittees = useMemo(() => registrationCommitteeOptions(committees), [committees]);
  const committeeIds = useMemo(() => openCommittees.map((c) => c.id), [openCommittees]);

  const committeeRowOn = formFields.some((f) => f.enabled && f.name === 'preferredCommitteeId');
  /** Someone who says they belong to no committee has no committee to name, so the selector closes. */
  const membershipSaysNo = formData.committeeMembership === 'no';

  const visibleFields = useMemo(
    () =>
      formFields
        .filter((f) => f.enabled)
        .sort((a, b) => a.order - b.order)
        .filter((f) => {
          // A membership question with no selector behind it cannot be answered, so the two travel
          // together: switching the committee row off hides the question that opens it.
          if (f.name === 'committeeMembership') return committeeRowOn;
          if (f.name === 'preferredCommitteeId' || f.name === 'secondCommitteePreferenceId') return !membershipSaysNo;
          return true;
        }),
    [formFields, committeeRowOn, membershipSaysNo]
  );

  /** Validation is held to the options the applicant was really offered, committees included. */
  const fieldsForValidation: RegistrationFieldSpec[] = visibleFields.map((f) =>
    f.name === 'preferredCommitteeId' || f.name === 'secondCommitteePreferenceId'
      ? { ...f, options: committeeIds }
      : f
  );

  // The same observer the public page uses, bound here so the blocks of this sheet can travel.
  useEffect(() => initRevealSystem(), []);

  /**
   * A field the operator switched on, or a committee selector a radio button opens, is not in the
   * observer's list yet — and a reveal that never sees its element leaves the answer at opacity 0
   * forever. Every redraw of the questionnaire hands the new controls over.
   */
  useEffect(() => {
    refreshReveals();
  }, [visibleFields, fieldErrors, submitted]);

  /**
   * The bar counts what the applicant was actually asked, so switching a question off cannot leave it
   * reading full while an answer is still missing.
   */
  const progress = useMemo(() => {
    const asked: string[] = [...visibleFields.filter((f) => f.required).map((f) => f.name), ...ACCOUNT_FIELDS];
    const answerOf = (name: string) =>
      name in account ? account[name as (typeof ACCOUNT_FIELDS)[number]] : formData[name];
    const isAnswered = (name: string) => {
      const value = answerOf(name);
      return typeof value === 'boolean' ? value : String(value ?? '').trim().length > 0;
    };
    return { total: asked.length, done: asked.filter(isAnswered).length };
  }, [visibleFields, formData, account]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const membership = answer('committeeMembership');
    const identity: RegistrationInput = {
      fullName: formData.fullName,
      email: formData.universityEmail,
      username: account.username,
      password: account.password,
      confirmPassword: account.confirmPassword,
      committeeId: resolveCommitteeAnswer(membership, answer('preferredCommitteeId')),
      acceptedPolicies: !!formData.agreedToPolicies,
      studentId: answer('studentId'),
      academicYear: answer('academicYear'),
      department: answer('department'),
      phone: answer('phone'),
      committeeMembership: membership,
      secondCommitteePreferenceId: resolveCommitteeAnswer(membership, answer('secondCommitteePreferenceId')),
      technicalSkills: answer('technicalSkills'),
      previousExperience: answer('previousExperience'),
      motivation: answer('motivation'),
      availabilityHours: answer('availabilityHours'),
    };

    const errors = validateRegistration(identity, fieldsForValidation);
    const rejected = Object.keys(errors).length;
    setFieldErrors(errors);
    if (rejected > 0) {
      setFormError(
        rejected === 1 ? 'One detail below needs your attention.' : `${rejected} details below need your attention.`
      );
      return;
    }

    setBusy(true);
    const outcome = await register(identity);
    setBusy(false);

    if (!outcome.ok) {
      setFormError(outcome.failure.message);
      // The adapter answers per field too; a generic message alone left the applicant guessing.
      setFieldErrors((outcome.failure.fields ?? {}) as Partial<Record<FieldErrorKey, string>>);
      setAccount((prev) => ({ ...prev, password: '', confirmPassword: '' }));
      return;
    }

    // The provider holds the identity; this row is the chapter's copy of the questionnaire.
    submitApplication({
      fullName: formData.fullName,
      universityEmail: formData.universityEmail,
      studentId: identity.studentId,
      academicYear: identity.academicYear,
      department: identity.department,
      phone: identity.phone,
      committeeMembership: identity.committeeMembership,
      preferredCommitteeId: identity.committeeId ?? '',
      secondCommitteePreferenceId: identity.secondCommitteePreferenceId,
      technicalSkills: identity.technicalSkills,
      previousExperience: identity.previousExperience,
      motivation: identity.motivation,
      availabilityHours: identity.availabilityHours,
      agreedToPolicies: formData.agreedToPolicies,
      authUserId: outcome.receipt.reference,
    });

    setReceipt({
      reference: outcome.receipt.reference,
      emailVerificationRequired: Boolean(outcome.receipt.emailVerificationRequired),
    });
    setSubmitted(true);
    toast(
      outcome.receipt.emailVerificationRequired
        ? 'Account created — confirm your email address, then sign in'
        : 'Account created — you can sign in now'
    );
  };

  if (submitted) {
    const needsVerification = Boolean(receipt?.emailVerificationRequired);
    const reference = receipt?.reference || formData.universityEmail;
    // True only when the open session belongs to *this* new account. A Super Admin who registers
    // somebody else from the same device must not be offered a button that would carry them into
    // the workspace on their own, unchanged session.
    const alreadySignedIn = status === 'signed_in' && identity?.id === receipt?.reference;
    return (
      <div className="min-h-screen bg-ivory dark:bg-bg flex flex-col justify-center items-center px-4 py-12">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.45, ease: easings.out }}
          className="max-w-md w-full bg-surface rounded-sheet border border-border shadow-overlay p-8 text-center"
        >
          <div className="w-16 h-16 bg-success/15 text-success-ink rounded-card flex items-center justify-center mx-auto mb-4">
            {needsVerification ? (
              <MailCheck className="w-10 h-10" />
            ) : (
              <svg
                className="reg-draw w-10 h-10"
                viewBox="0 0 48 48"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <circle cx="24" cy="24" r="22" />
                <path d="M14.5 24.5 L21 31 L33 17.5" />
              </svg>
            )}
          </div>
          <h2 className="text-2xl font-bold text-ink-brand">
            {needsVerification ? 'One step left: confirm your email' : 'Account created'}
          </h2>
          <p className="text-body text-ink-muted mt-2 leading-relaxed">
            {needsVerification ? (
              <>
                We sent a confirmation link to <strong>{formData.universityEmail}</strong>. Open it, then sign in
                with the password you chose. This is your email provider checking the address — nobody inside the
                chapter has to approve you.
              </>
            ) : (
              <>
                Your account is ready. Sign in with <strong>{formData.universityEmail}</strong> and the password you
                chose — no administrator has to approve you first.
              </>
            )}
          </p>
          <div className="mt-6 p-4 bg-surface-sunken rounded-card border border-border text-caption text-ink-muted text-left space-y-2">
            <div>
              <strong>Reference:</strong>{' '}
              <Split as="span" className="font-mono" label={reference}>
                {reference}
              </Split>
            </div>
            <div><strong>Preferred Committee:</strong> {formData.committeeMembership === 'no' ? 'None — you told us you do not belong to one yet' : (committees.find(c => c.id === formData.preferredCommitteeId)?.name ?? 'Not recorded')}</div>
            <div><strong>Department:</strong> {formData.department || 'Not recorded'} · <strong>Year:</strong> {formData.academicYear || 'Not recorded'}</div>
            <div><strong>Email:</strong> {formData.universityEmail}</div>
            {needsVerification ? (
              <div>
                <strong>Status:</strong> <span className="text-ink-accent font-bold">Awaiting email confirmation</span>
                <p className="mt-1 text-ink-muted">
                  Nothing is pending from a person. The address check is the only step between you and the workspace.
                </p>
              </div>
            ) : (
              <div><strong>Status:</strong> <span className="text-success-ink font-bold">Active</span></div>
            )}
            <ol className="pt-1 pl-4 list-decimal space-y-1 text-ink-muted">
              {needsVerification ? (
                <li>Open the confirmation link in your inbox — check the spam folder if it is not there within a few minutes.</li>
              ) : (
                <li>Sign in now; the member workspace opens straight away.</li>
              )}
              <li>Later, an officer records which committee you sit on. Placement is a roster change, not a condition of access.</li>
            </ol>
          </div>
          <p className="mt-4 text-micro text-ink-subtle inline-flex items-start gap-1.5 text-left">
            <ShieldCheck className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden />
            No role is chosen on this form — every new account starts as a member, and only an authorized officer can
            change that afterwards.
          </p>
          <div className="mt-8 space-y-3">
            {alreadySignedIn && (
              <button
                onClick={onEnterWorkspace}
                className="w-full py-3 bg-green-dark text-white font-bold rounded-card text-caption hover:brightness-110 transition inline-flex items-center justify-center gap-2"
              >
                <LogIn className="w-4 h-4" aria-hidden />
                Enter the workspace
              </button>
            )}
            {!alreadySignedIn && (
              <button
                onClick={onNavigateToLogin}
                className="w-full py-3 bg-brand text-white font-bold rounded-card text-caption hover:bg-brand-ink transition"
              >
                {needsVerification ? 'I have confirmed — sign in' : 'Sign into Member Portal'}
              </button>
            )}
            <button
              onClick={onBackToHome}
              className="w-full py-2.5 text-caption text-ink-brand font-semibold hover:underline"
            >
              Return to Official Website
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ivory dark:bg-bg py-12 px-4 sm:px-6 lg:px-8">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: easings.out }}
        className="max-w-3xl mx-auto"
      >

        {/* Navigation Bar */}
        <div className="flex items-center justify-between mb-8">
          <button
            onClick={onBackToHome}
            className="inline-flex items-center gap-1.5 text-caption font-bold text-ink-brand hover:text-ink-accent transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Website
          </button>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <img src="/branding/esme_logo.png" alt="ESME" className="h-7 w-auto object-contain" />
            <span className="text-caption font-bold text-ink-brand">Recruitment 2026-2027</span>
          </div>
        </div>

        {/* Header */}
        <div data-rv className="rv reg-step bg-gradient-to-r from-brand to-brand-ink text-white rounded-sheet p-8 sm:p-10 shadow-overlay mb-8 relative overflow-hidden">
          <div className="relative z-10">
            <span className="px-3 py-1 bg-accent text-slate-950 text-micro font-black uppercase rounded-control tracking-wider">
              Student Registration Portal
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold mt-3">
              Join ESME CU Student Chapter
            </h1>
            <p className="text-caption sm:text-body text-white/80 mt-2 max-w-xl leading-relaxed">
              Empowering a Comprehensive Engineering Generation: Bridging the Gap Between Academia and the Industry of the Future.
            </p>
          </div>
        </div>

        <div
          className="reg-progress mb-8"
          role="progressbar"
          aria-label="Required answers completed"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
        >
          <span style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} />
        </div>

        {/* Dynamic Form Builder Renderer.
            `noValidate` keeps one voice: the chapter's rules report every refusal at once, instead of
            the browser stopping the click at the first empty control and hiding the rest. The
            `required`/`type` attributes stay for autofill and screen readers, and the store runs the
            same `validateRegistration()` on the way in, so nothing is let through. */}
        <form onSubmit={handleSubmit} noValidate className="bg-surface rounded-sheet border border-border shadow-card p-6 sm:p-10 space-y-6">
          {/* The summary sits above the fields it points at, so a refusal is read before the form. */}
          {formError && (
            <p role="alert" className="reg-error rounded-card border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-caption text-danger">
              {formError}
            </p>
          )}

          <div data-rv className="rv reg-step border-b border-border-subtle pb-4">
            <h2 className="text-base font-bold text-ink-brand">Applicant Information</h2>
            <p className="text-caption text-ink-muted">All fields marked with an asterisk are required.</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {visibleFields.map((field) => {
              // Every control is labelled by the schema, so the label has to be attached to it —
              // a screen reader announces "edit text" for an unassociated field.
              const inputId = `reg-field-${field.name}`;
              const fieldMessage = errorFor(field.name);
              const describedBy =
                [
                  field.description ? `${inputId}-help` : null,
                  fieldMessage ? `${inputId}-error` : null,
                ].filter(Boolean).join(' ') || undefined;
              // Whatever `describedBy` points at has to exist, so the help line renders in every
              // branch that claims it.
              const helpNote = field.description ? (
                <p id={`${inputId}-help`} className="text-micro text-ink-subtle">{field.description}</p>
              ) : null;

              if (field.type === 'textarea') {
                return (
                  <div
                    key={field.id}
                    data-rv
                    data-refused={fieldMessage ? '1' : '0'}
                    className="rv reg-field sm:col-span-2 space-y-1.5"
                  >
                    <label htmlFor={inputId} className="block text-caption font-bold text-ink">
                      {field.label} {field.required && <span className="text-danger">*</span>}
                    </label>
                    {helpNote}
                    <textarea
                      id={inputId}
                      aria-describedby={describedBy}
                      aria-invalid={fieldMessage ? true : undefined}
                      required={field.required}
                      rows={3}
                      value={formData[field.name] || ''}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                      placeholder={`Enter your ${field.label.toLowerCase()}...`}
                      className="w-full px-3.5 py-2.5 rounded-card border border-border bg-surface text-caption outline-none transition-[border-color,box-shadow] duration-micro focus:ring-[3px] focus:ring-focus/30 focus:border-brand aria-invalid:border-danger"
                    />
                    <FieldErrorNote id={inputId} message={fieldMessage} />
                  </div>
                );
              }

              if (field.type === 'select') {
                // If this is committee preference, populate from live committees
                if (field.name === 'committeeMembership') {
                  return (
                    <div
                      key={field.id}
                      data-rv
                      data-refused={fieldMessage ? '1' : '0'}
                      className="rv reg-field sm:col-span-2 space-y-1.5"
                    >
                      <span id={`${inputId}-label`} className="block text-caption font-bold text-ink">
                        {field.label} {field.required && <span className="text-danger">*</span>}
                      </span>
                      {helpNote}
                      <div
                        role="radiogroup"
                        aria-labelledby={`${inputId}-label`}
                        aria-describedby={describedBy}
                        aria-invalid={fieldMessage ? true : undefined}
                        className="flex flex-wrap gap-3"
                      >
                        {COMMITTEE_MEMBERSHIP_CHOICES.map((choice) => (
                          <label key={choice.value} className="flex items-center gap-2 cursor-pointer">
                            <input
                              id={`${inputId}-${choice.value}`}
                              type="radio"
                              name={field.name}
                              value={choice.value}
                              checked={formData[field.name] === choice.value}
                              onChange={() => handleChange(field.name, choice.value)}
                              className="w-4 h-4 text-brand border-border-strong focus:ring-focus"
                            />
                            <span className="text-caption font-semibold text-ink">{choice.label}</span>
                          </label>
                        ))}
                      </div>
                      <FieldErrorNote id={inputId} message={fieldMessage} />
                    </div>
                  );
                }

                if (field.name === 'preferredCommitteeId' || field.name === 'secondCommitteePreferenceId') {
                  // An applicant who has said they belong to a committee has to say which one, whether
                  // or not the schema row itself is marked required; a second preference stays optional.
                  const mustChoose =
                    field.required || (field.name === 'preferredCommitteeId' && formData.committeeMembership === 'yes');
                  // A selector with nothing selected shows the browser's first committee, which would
                  // file a membership nobody chose — so the unanswered state is a row of its own.
                  const blankText =
                    field.name === 'secondCommitteePreferenceId'
                      ? 'None / No second preference'
                      : openCommittees.length === 0
                        ? 'No committee is open for selection right now'
                        : mustChoose
                          ? 'Choose the committee you belong to'
                          : 'No preference — an administrator will discuss where I fit';
                  return (
                    <div
                      key={field.id}
                      data-rv
                      data-refused={fieldMessage ? '1' : '0'}
                      className="rv reg-field space-y-1.5"
                    >
                      <label htmlFor={inputId} className="block text-caption font-bold text-ink">
                        {field.label} {mustChoose && <span className="text-danger">*</span>}
                      </label>
                      {helpNote}
                      <select
                        id={inputId}
                        aria-describedby={describedBy}
                        aria-invalid={fieldMessage ? true : undefined}
                        required={mustChoose && openCommittees.length > 0}
                        value={formData[field.name] || ''}
                        onChange={(e) => handleChange(field.name, e.target.value)}
                        className="w-full px-3.5 py-2.5 rounded-card border border-border bg-surface text-caption outline-none transition-[border-color,box-shadow] duration-micro focus:ring-[3px] focus:ring-focus/30 focus:border-brand aria-invalid:border-danger"
                      >
                        <option value="">{blankText}</option>
                        {openCommittees.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.shortCode})
                          </option>
                        ))}
                      </select>
                      {mustChoose && openCommittees.length === 0 && (
                        <p className="text-micro text-ink-subtle">
                          No committee is open for selection right now. Leave this unanswered and an
                          administrator will place you once one is.
                        </p>
                      )}
                      <FieldErrorNote id={inputId} message={fieldMessage} />
                    </div>
                  );
                }

                return (
                  <div
                    key={field.id}
                    data-rv
                    data-refused={fieldMessage ? '1' : '0'}
                    className="rv reg-field space-y-1.5"
                  >
                    <label htmlFor={inputId} className="block text-caption font-bold text-ink">
                      {field.label} {field.required && <span className="text-danger">*</span>}
                    </label>
                    {helpNote}
                    <select
                      id={inputId}
                      aria-describedby={describedBy}
                      aria-invalid={fieldMessage ? true : undefined}
                      required={field.required}
                      value={formData[field.name] || ''}
                      onChange={(e) => handleChange(field.name, e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-card border border-border bg-surface text-caption outline-none transition-[border-color,box-shadow] duration-micro focus:ring-[3px] focus:ring-focus/30 focus:border-brand aria-invalid:border-danger"
                    >
                      <option value="">
                        {field.required ? 'Select an option' : 'Choose one (optional)'}
                      </option>
                      {(field.options || []).map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                    <FieldErrorNote id={inputId} message={fieldMessage} />
                  </div>
                );
              }

              if (field.type === 'checkbox') {
                return (
                  <div
                    key={field.id}
                    data-rv
                    data-refused={fieldMessage ? '1' : '0'}
                    className="rv reg-field sm:col-span-2 space-y-1.5 pt-2"
                  >
                    {helpNote}
                    <label className="flex items-start gap-3 cursor-pointer">
                      <input
                        id={inputId}
                        type="checkbox"
                        aria-describedby={describedBy}
                        aria-invalid={fieldMessage ? true : undefined}
                        required={field.required}
                        checked={!!formData[field.name]}
                        onChange={(e) => handleChange(field.name, e.target.checked)}
                        className="mt-1 w-4 h-4 rounded text-brand border-border-strong focus:ring-focus"
                      />
                      <span className="text-caption text-ink leading-relaxed font-medium">
                        {field.label} {field.required && <span className="text-danger">*</span>}
                      </span>
                    </label>
                    <FieldErrorNote id={inputId} message={fieldMessage} />
                  </div>
                );
              }

              return (
                <div
                  key={field.id}
                  data-rv
                  data-refused={fieldMessage ? '1' : '0'}
                  className="rv reg-field space-y-1.5"
                >
                  <label htmlFor={inputId} className="block text-caption font-bold text-ink">
                    {field.label} {field.required && <span className="text-danger">*</span>}
                  </label>
                  {helpNote}
                  <input
                    id={inputId}
                    type={field.type}
                    aria-describedby={describedBy}
                    aria-invalid={fieldMessage ? true : undefined}
                    required={field.required}
                    value={formData[field.name] || ''}
                    onChange={(e) => handleChange(field.name, e.target.value)}
                    placeholder={`Your ${field.label.toLowerCase()}`}
                    className="w-full px-3.5 py-2.5 rounded-card border border-border bg-surface text-caption outline-none transition-[border-color,box-shadow] duration-micro focus:ring-[3px] focus:ring-focus/30 focus:border-brand aria-invalid:border-danger"
                  />
                  <FieldErrorNote id={inputId} message={fieldMessage} />
                </div>
              );
            })}
          </div>

          {/* Optional CV attachment validated against recruitment-cv bucket rules */}
          <div data-rv className="rv reg-field space-y-2 pt-2">
            <span className="block text-caption font-bold text-ink">CV / Resume (optional)</span>
            <FileUpload
              bucket="recruitment-cv"
              pathSegments={[account.username || 'applicant']}
              label="Upload CV or resume"
              buttonText="Attach CV (PDF / DOCX)"
              onUploaded={(uploaded) => {
                setCvUpload({ name: uploaded.name, path: uploaded.path });
                toast(`Attached ${uploaded.name}`, 'success');
              }}
            />
            {cvUpload && (
              <p className="text-micro font-semibold text-success-ink">
                Attached: {cvUpload.name}
              </p>
            )}
          </div>

          {/* Account credentials — created on the provider, never stored here */}
          <div data-rv className="rv reg-step pt-6 border-t border-border-subtle space-y-4">
            <div>
              <h2 className="text-base font-bold text-ink-brand">Chapter account</h2>
              <p className="text-caption text-ink-muted">
                These credentials sign you in. They are sent to the authentication provider and are never written into
                this browser or this repository.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div data-rv data-refused={fieldErrors.username ? '1' : '0'} className="rv reg-field space-y-1.5">
                <label htmlFor="reg-username" className="block text-caption font-bold text-ink">
                  Username <span className="text-danger">*</span>
                </label>
                <input
                  id="reg-username"
                  value={account.username}
                  aria-invalid={fieldErrors.username ? true : undefined}
                  aria-describedby={fieldErrors.username ? 'reg-username-error' : undefined}
                  onChange={(e) => {
                    setAccount({ ...account, username: e.target.value.toLowerCase() });
                    clearError('username');
                  }}
                  autoComplete="username"
                  required
                  placeholder="lowercase, 3-30 characters"
                  className="w-full px-3.5 py-2.5 rounded-card border border-border bg-surface text-caption outline-none transition-[border-color,box-shadow] duration-micro focus:ring-[3px] focus:ring-focus/30 focus:border-brand aria-invalid:border-danger"
                />
                <FieldErrorNote id="reg-username" message={fieldErrors.username} />
              </div>
              <div data-rv data-refused={fieldErrors.password ? '1' : '0'} className="rv reg-field space-y-1.5">
                <label htmlFor="reg-password" className="block text-caption font-bold text-ink">
                  Password <span className="text-danger">*</span>
                </label>
                <input
                  id="reg-password"
                  type="password"
                  value={account.password}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={fieldErrors.password ? 'reg-password-error' : undefined}
                  onChange={(e) => {
                    setAccount({ ...account, password: e.target.value });
                    clearError('password');
                  }}
                  autoComplete="new-password"
                  required
                  className="w-full px-3.5 py-2.5 rounded-card border border-border bg-surface text-caption outline-none transition-[border-color,box-shadow] duration-micro focus:ring-[3px] focus:ring-focus/30 focus:border-brand aria-invalid:border-danger"
                />
                <FieldErrorNote id="reg-password" message={fieldErrors.password} />
              </div>
              <div data-rv data-refused={fieldErrors.confirmPassword ? '1' : '0'} className="rv reg-field space-y-1.5 sm:col-span-2">
                <label htmlFor="reg-confirm" className="block text-caption font-bold text-ink">
                  Confirm password <span className="text-danger">*</span>
                </label>
                <input
                  id="reg-confirm"
                  type="password"
                  value={account.confirmPassword}
                  aria-invalid={fieldErrors.confirmPassword ? true : undefined}
                  aria-describedby={fieldErrors.confirmPassword ? 'reg-confirm-error' : undefined}
                  onChange={(e) => {
                    setAccount({ ...account, confirmPassword: e.target.value });
                    clearError('confirmPassword');
                  }}
                  autoComplete="new-password"
                  required
                  className="w-full px-3.5 py-2.5 rounded-card border border-border bg-surface text-caption outline-none transition-[border-color,box-shadow] duration-micro focus:ring-[3px] focus:ring-focus/30 focus:border-brand aria-invalid:border-danger"
                />
                <FieldErrorNote id="reg-confirm" message={fieldErrors.confirmPassword} />
                <PasswordChecklist checks={passwordChecksView} />
              </div>
            </div>
          </div>

          <div data-rv className="rv reg-step pt-4 border-t border-border-subtle flex items-center justify-between gap-4">
            <span className="text-micro text-ink-subtle">
              No approval step — your account is active as soon as you submit.
            </span>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy || undefined}
              className="relative px-8 py-3.5 bg-accent hover:bg-accent-strong disabled:opacity-60 text-slate-950 font-bold rounded-card text-caption shadow-card transition-[background-color,box-shadow,transform] duration-micro motion-safe:hover:-translate-y-px hover:shadow-raised motion-safe:active:translate-y-0 flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              <span
                aria-hidden={busy || undefined}
                className={`inline-flex items-center gap-2 transition-opacity duration-micro ${busy ? 'opacity-0' : 'opacity-100'}`}
              >
                <Send className="w-3.5 h-3.5" aria-hidden />
                Submit Application
              </span>
              <span
                aria-hidden={!busy || undefined}
                className={`absolute inset-0 inline-flex items-center justify-center gap-2 transition-opacity duration-micro ${busy ? 'opacity-100' : 'opacity-0'}`}
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Submitting…
              </span>
            </button>
          </div>

        </form>

      </motion.div>
    </div>
  );
};
