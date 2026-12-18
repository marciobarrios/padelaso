import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useTranslations } from "use-intl";
import { qrCode } from "@padelaso/domain/qr";
import { Sheet } from "../components/sheet";
import { useStyles as useUIStyles } from "../components/ui";
import { theme } from "../theme";
import { useFullBrightness } from "./use-full-brightness";

/**
 * An invite link as a large QR code for friends standing next to you
 * (MAR-551). Black on white in dark mode too, with
 * the screen at full brightness, so cameras read it in the sun.
 */
export function InviteQrSheet({
  visible,
  group,
  url,
  hint,
  onClose,
}: {
  visible: boolean;
  group: { name: string; emoji: string };
  /** Kept after closing, so the code doesn't vanish while the sheet slides away. */
  url: string | null;
  hint: string;
  onClose: () => void;
}) {
  const ui = useUIStyles();
  const t = useTranslations("groups.invite");
  const code = useMemo(() => url && qrCode(url), [url]);
  useFullBrightness(visible);

  return (
    <Sheet visible={visible} title={`${group.emoji} ${group.name}`} onClose={onClose}>
      {code && (
        <View accessible accessibilityRole="image" accessibilityLabel={t("qrLabel", { name: group.name })} style={styles.code}>
          <Svg width="100%" height="100%" viewBox={`0 0 ${code.size} ${code.size}`}>
            <Path d={code.path} fill="black" />
          </Svg>
        </View>
      )}
      <Text style={[ui.body, styles.hint]}>{hint}</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  code: {
    width: "100%",
    maxWidth: 440,
    aspectRatio: 1,
    alignSelf: "center",
    marginBottom: theme.space.md,
    borderRadius: 16,
    backgroundColor: "white",
    overflow: "hidden",
  },
  hint: { textAlign: "center" },
});
