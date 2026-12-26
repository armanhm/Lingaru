import { useRef } from "react";
import { useTranslation } from "react-i18next";
import client from "../../api/client";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import { setSavedMenuPosition, useSavedMenuPosition } from "../../hooks/useMenuPosition";

/** Where the glass menu sits on a wide screen (hooks/useMenuPosition.js), and the choice, which saves at once. */
export function useMenuPlace() {
  const { t } = useTranslation();
  const { refreshUser } = useAuth();
  const { showToast } = useToast();
  const menuPosition = useSavedMenuPosition();
  // A save in flight: a second choice waits for it. The radios stay enabled,
  // so keyboard focus never drops to the page.
  const menuSaving = useRef(false);

  // The menu moves the moment the learner chooses; only the place is sent
  // (the server merges preferences, so nothing else is touched, never unsaved
  // edits from Learning), and it is put back if the save fails.
  const handleMenuPosition = async (next) => {
    const before = menuPosition;
    if (next === before || menuSaving.current) return;
    menuSaving.current = true;
    setSavedMenuPosition(next);
    try {
      await client.patch("/users/me/", { preferences: { menu_position: next } });
      refreshUser?.()?.catch?.(() => {});
    } catch {
      setSavedMenuPosition(before);
      showToast(t("settings.menu.position.errorToast"), "error");
    } finally {
      menuSaving.current = false;
    }
  };

  return { menuPosition, handleMenuPosition };
}
