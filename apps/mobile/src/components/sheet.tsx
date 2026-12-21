import type { ReactNode } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { Heading, OnCover } from "./ui";
import { theme, themedStyles } from "../theme";

const ios = Platform.OS === "ios";

/**
 * A list to pick from, like the web's bottom drawers: iOS presents a native
 * page sheet; Android ignores presentationStyle, so it gets a floating bottom
 * sheet over a dimmed backdrop, with the title centred as on the web.
 */
export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const common = useTranslations("common");
  const { width, fontScale } = useWindowDimensions();
  // At iOS's accessibility text sizes, a title beside «Cerrar» would break inside a word.
  const stacked = ios && width / fontScale < 240;
  return (
    <Modal
      visible={visible}
      animationType="slide"
      {...(ios ? { presentationStyle: "pageSheet" } : { transparent: true, statusBarTranslucent: true, navigationBarTranslucent: true })}
      onRequestClose={onClose}
    >
      {/* The sheet has its own background, also when it opens from the blue cover. */}
      <OnCover.Provider value={false}>
        <SafeAreaProvider>
          <View style={ios ? styles.fill : styles.backdrop}>
            {!ios && (
              <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} importantForAccessibility="no" />
            )}
            <SafeAreaView
              style={[styles.sheet, !ios && styles.bottomSheet]}
              edges={ios ? ["top", "bottom", "left", "right"] : ["bottom", "left", "right"]}
            >
              {!ios && <View style={styles.grabber} />}
              <View style={[styles.header, !ios && styles.floatingHeader, stacked && styles.stackedHeader]}>
                {!ios && <View style={styles.side} />}
                <View style={!stacked && styles.title}>
                  {ios ? (
                    <Heading>{title}</Heading>
                  ) : (
                    <Text accessibilityRole="header" style={styles.centredTitle}>
                      {title}
                    </Text>
                  )}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={common("close")}
                  onPress={onClose}
                  hitSlop={8}
                  style={({ pressed }) => [ios ? styles.close : styles.side, stacked && styles.stackedClose, pressed && styles.pressed]}
                >
                  <Text style={ios ? styles.closeText : styles.closeIcon}>{ios ? common("close") : "✕"}</Text>
                </Pressable>
              </View>
              <ScrollView contentContainerStyle={styles.list}>{children}</ScrollView>
            </SafeAreaView>
          </View>
        </SafeAreaProvider>
      </OnCover.Provider>
    </Modal>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    pressed: { opacity: 0.75 },
    fill: { flex: 1 },
    sheet: { flex: 1, backgroundColor: colors.background },
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.6)" },
    // Android floats the sheet off the edges, as the web's drawer: 28 radius, 3 px outline, card colour.
    bottomSheet: {
      flex: 0,
      maxHeight: "85%",
      margin: theme.space.sm,
      borderRadius: 28,
      borderColor: colors.line,
      borderWidth: 3,
      backgroundColor: colors.surface,
      overflow: "hidden",
    },
    grabber: { alignSelf: "center", width: 100, height: 6, borderRadius: 3, marginTop: theme.space.md, backgroundColor: colors.border },
    floatingHeader: { alignItems: "center", paddingTop: theme.space.md },
    side: { width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
    centredTitle: { color: colors.text, fontFamily: theme.font.heading, fontSize: 24, lineHeight: 28, textAlign: "center" },
    closeIcon: { color: colors.muted, fontFamily: theme.font.bold, fontSize: 18 },
    header: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: theme.space.sm,
      padding: theme.space.lg,
      paddingBottom: theme.space.md,
    },
    // «Cerrar» goes above the title, still on the right; the list's narrower sides leave longer words room.
    stackedHeader: { flexDirection: "column-reverse", alignItems: "stretch", paddingHorizontal: theme.space.md },
    title: { flex: 1, minWidth: 0 },
    close: { minHeight: 44, justifyContent: "center", paddingHorizontal: theme.space.sm },
    stackedClose: { alignSelf: "flex-end" },
    closeText: { color: colors.accent, fontFamily: theme.font.bold, fontSize: 17 },
    list: { paddingHorizontal: theme.space.md, paddingBottom: theme.space.lg, gap: theme.space.xs },
  }),
);
