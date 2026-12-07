import { useState } from "react";
import { Action, Body, Field, Heading } from "../components/ui";
import { useAuth } from "./provider";
import { useTranslations } from "use-intl";

/**
 * Email and password sign-in for a local Supabase stack's seeded accounts
 * (MAR-404). The sign-in screen renders it only when `passwordSignIn` is true.
 */
export function PasswordSignIn() {
  const { state, controller } = useAuth();
  const t = useTranslations("native.auth.password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const ready = !!email.trim() && !!password && !state.busy && !!controller;
  const submit = () => {
    if (ready) void controller?.signInWithPassword(email, password);
  };
  return (
    <>
      <Heading>{t("title")}</Heading>
      <Body muted>{t("hint")}</Body>
      <Field
        label={t("email")}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        returnKeyType="next"
        editable={!state.busy}
      />
      <Field
        label={t("password")}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
        editable={!state.busy}
      />
      <Action label={t("submit")} disabled={!ready} onPress={submit} />
    </>
  );
}
