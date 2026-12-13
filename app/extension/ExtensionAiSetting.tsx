import { useState } from "react";
import type { ExtensionAi } from "../../shared/extension";
import settings from "../pages/SettingsPage.module.css";
import { SettingsRow } from "../pages/SettingsRow";
import { usePointer } from "../recipes/usePointer";
import { useExtensionAi } from "./extensionAi";

// Settings › Devices, with the browser extensions (U55 part 5, owner's choices 2026-12-09): what
// Fennl's button does with a page it can only read with AI, which uses one of the month's AI
// imports: ask first, always read it, or never.

const CHOICES: [ExtensionAi, string][] = [
  ["ask", "Ask first"],
  ["always", "Always"],
  ["never", "Never"],
];

export function ExtensionAiSetting() {
  const laptop = usePointer();
  const [choice, choose] = useExtensionAi();
  const [failed, setFailed] = useState(false);
  const help = (
    <p className={settings.help}>
      {failed
        ? "Couldn’t save this to your account just now. Choose it again to retry."
        : "When the Fennl button can only read a page with AI, which uses an AI import."}
    </p>
  );
  const control = (
    <div className={settings.segmented}>
      {CHOICES.map(([value, label]) => (
        <label key={value} className={settings.segment}>
          <input
            type="radio"
            name="extension-ai"
            value={value}
            checked={choice === value}
            onChange={() => void choose(value).then((ok) => setFailed(!ok))}
          />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
  if (laptop) {
    return (
      <SettingsRow name="Pages that need AI" help={help} group>
        {control}
      </SettingsRow>
    );
  }
  return (
    <fieldset className={settings.fieldset}>
      <legend>Pages that need AI</legend>
      {help}
      {control}
    </fieldset>
  );
}
