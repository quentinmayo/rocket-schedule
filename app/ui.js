"use client";
import { cloneElement, useEffect, useId, useRef, useState } from "react";
import { Rocket, X, Check, Copy } from "lucide-react";
export async function request(path, method = "GET", data) {
  const response = await fetch("/api/v1/" + path, {
    method,
    cache: "no-store",
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json();
  if (!response.ok) {
    const e = new Error(result.error || "Request failed.");
    e.status = response.status;
    throw e;
  }
  return result;
}
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <Rocket size={22} />
      </span>
      Rocket Schedule
    </div>
  );
}
export function Badge({ status }) {
  return (
    <span className={"badge " + status.toLowerCase()}>
      <i />
      {status}
    </span>
  );
}
export function Modal({ title, children, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button aria-label="Close" className="icon" onClick={onClose}>
          <X size={19} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function CopyBox({ value, secret = false }) {
  const ref = useRef(null),
    [message, set] = useState("");
  async function copy() {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(value);
      else {
        ref.current.select();
        if (!document.execCommand("copy")) throw Error();
      }
      set("Copied");
    } catch {
      ref.current.select();
      set("Selected for copying");
    }
  }
  return (
    <div className="copybox">
      <textarea
        ref={ref}
        aria-label={secret ? "API key" : "Instructions"}
        rows={secret ? 2 : 6}
        readOnly
        value={value}
      />
      <button type="button" className="secondary" onClick={copy}>
        {message === "Copied" ? <Check size={16} /> : <Copy size={16} />}{" "}
        {message || "Copy"}
      </button>
    </div>
  );
}
export function Field({ label, children }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {cloneElement(children, { id })}
    </div>
  );
}
export function ErrorLine({ error }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null;
}
export function useAction() {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function run(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { run, error, busy };
}
