"use client";

import { useState, type FormEvent } from "react";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function HeroEmailForm() {
  const [email, setEmail] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = email.trim();
    if (!EMAIL_RE.test(value)) return;
    window.location.href = `/auth/signin?callbackUrl=${encodeURIComponent("/me")}&email=${encodeURIComponent(value)}`;
  };

  return (
    <form className="embassy-hero__email" onSubmit={submit}>
      <label htmlFor="hero-email" className="sr-only">
        Email address
      </label>
      <div className="embassy-hero__email-field">
        <input
          id="hero-email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button type="submit" className="start-now start-now--green">
          Get your passport!
        </button>
      </div>
    </form>
  );
}
