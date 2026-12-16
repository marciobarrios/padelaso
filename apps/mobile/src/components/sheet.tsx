import type { ReactNode } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { useTranslations } from "use-intl";
import { Heading } from "./ui";
import { theme, themedStyles } from "../theme";

const ios = Platform.OS === "ios";

/**
 * A list to pick from, like the web's bottom drawers: iOS presents a native
 * page sheet; Android ignores presentationStyle, so it gets a bottom sheet
 * over a dimmed backdrop.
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
  return (
    <Modal
      visible={visible}
      animationType="slide"
      {...(ios ? { presentationStyle: "pageSheet" } : { transparent: true, statusBarTranslucent: true, navigationBarTranslucent: true })}
      onRequestClose={onClose}
    >
      <SafeAreaProvider>
        <View style={ios ? styles.fill : styles.backdrop}>
          {!ios && (
            <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} importantForAccessibility="no" />
          )}
          <SafeAreaView
            style={[styles.sheet, !ios && styles.bottomSheet]}
            edges={ios ? ["top", "bottom", "left", "right"] : ["bottom", "left", "right"]}
          >
            <View style={styles.header}>
              <View style={styles.title}>
                <Heading>{title}</Heading>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={onClose}
                hitSlop={8}
                style={({ pressed }) => [styles.close, pressed && styles.pressed]}
              >
                <Text style={styles.closeText}>{common("close")}</Text>
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.list}>{children}</ScrollView>
          </SafeAreaView>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
}

const useStyles = themedStyles((colors) =>
  StyleSheet.create({
    pressed: { opacity: 0.75 },
    fill: { flex: 1 },
    sheet: { flex: 1, backgroundColor: colors.background },
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.6)" },
    bottomSheet: {
      flex: 0,
      maxHeight: "85%",
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      borderColor: colors.border,
      borderWidth: 1,
      borderBottomWidth: 0,
    },
    header: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      gap: theme.space.sm,
      padding: theme.space.lg,
      paddingBottom: theme.space.md,
    },
    title: { flex: 1, minWidth: 0 },
    close: { minHeight: 44, justifyContent: "center", paddingHorizontal: theme.space.sm },
    closeText: { color: colors.accent, fontFamily: theme.font.body, fontSize: 17, fontWeight: "600" },
    list: { paddingHorizontal: theme.space.md, paddingBottom: theme.space.lg, gap: theme.space.xs },
  }),
);
