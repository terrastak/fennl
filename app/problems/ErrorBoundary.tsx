import { Component, type ReactNode } from "react";
import { describe, reportProblem } from "./report";
import styles from "./problems.module.css";

// A page that fails to show (H4): instead of a blank window, a short note with Reload, and Fennl
// is told (Records › Problems).

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    reportProblem({ kind: "error", ...describe(error) });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className={styles.page}>
        <h1 className={styles.title}>This page didn’t load</h1>
        <p className={styles.text}>
          Something went wrong on Fennl’s side, and Fennl has been told. Your recipes are safe in
          your account.
        </p>
        <button type="button" className={styles.button} onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}
