import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Defs, Pattern, Rect } from "react-native-svg";
import { theme, themedStyles } from "../theme";
import { OnCover } from "./ui";

/**
 * A whole screen in dotted court blue with its content centred, like the web's
 * `court-cover`: sign-in, invites, no group and 404. It draws no header, so its
 * route hides the stack's.
 */
export function Cover({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <Pattern id="dots" width={12} height={12} patternUnits="userSpaceOnUse">
            <Circle cx={6} cy={6} r={1.2} fill="white" fillOpacity={0.14} />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#dots)" />
      </Svg>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: Math.max(48, insets.top), paddingBottom: Math.max(48, insets.bottom) }]}
        // As on `Screen`: a tap submits while the keyboard is open, and iOS lifts the focused field.
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <OnCover.Provider value>
          <View style={styles.column}>{children}</View>
        </OnCover.Provider>
      </ScrollView>
    </View>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    fill: { flex: 1, backgroundColor: colors.court },
    content: { flexGrow: 1, justifyContent: "center", paddingHorizontal: theme.space.md },
    column: { width: "100%", maxWidth: 384, alignSelf: "center", gap: 20 },
  }),
);
