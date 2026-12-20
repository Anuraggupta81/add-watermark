import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Alert,
  findNodeHandle,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useQueryClient } from "@tanstack/react-query";
import {
  getGetAdminRequestsQueryKey,
  getGetAdminUsersQueryKey,
  useApproveAccessRequest,
  useDenyAccessRequest,
  useGetAdminRequests,
  useGetAdminUsers,
  useRemoveUserAccess,
  useUpdateUserRole,
  type AdminUser,
} from "@workspace/api-client-react";
import {
  AppText,
  Card,
  ErrorBanner,
  PrimaryButton,
  Screen,
  SecondaryButton,
} from "@/components/AppUI";
import { useAuth } from "@/hooks/useAuth";
import { useColors } from "@/hooks/useColors";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type AdminTab = "requests" | "users";

function formatRequestedAt(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return date.toLocaleString();
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export default function AdminScreen() {
  const colors = useColors();
  const auth = useAuth();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const requestsKey = getGetAdminRequestsQueryKey();
  const usersKey = getGetAdminUsersQueryKey();
  const requestsQuery = useGetAdminRequests();
  const usersQuery = useGetAdminUsers();
  const [tab, setTab] = useState<AdminTab>("requests");
  const [denyTarget, setDenyTarget] = useState<AdminUser | null>(null);
  const [denyReason, setDenyReason] = useState("");
  const [reasonFocused, setReasonFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [focusedTab, setFocusedTab] = useState<AdminTab | null>(null);
  const dialogHeading = useRef<React.ElementRef<typeof Text>>(null);

  useEffect(() => {
    if (!denyTarget) return;
    const timer = setTimeout(() => {
      const node = findNodeHandle(dialogHeading.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 100);
    return () => clearTimeout(timer);
  }, [denyTarget]);

  const refreshLists = async () => {
    setError(null);
    await Promise.all([requestsQuery.refetch(), usersQuery.refetch()]);
  };

  const approveMutation = useApproveAccessRequest({
    mutation: {
      onMutate: async ({ id }) => {
        await queryClient.cancelQueries({ queryKey: requestsKey });
        const previous = queryClient.getQueryData<AdminUser[]>(requestsKey);
        if (previous) {
          queryClient.setQueryData(
            requestsKey,
            previous.filter((user) => user.id !== id),
          );
        }
        return { previous };
      },
      onError: (caught, _variables, context) => {
        if (context?.previous) {
          queryClient.setQueryData(requestsKey, context.previous);
        }
        setError(errorMessage(caught, "The request could not be approved."));
      },
      onSuccess: (user) => {
        setError(null);
        setAnnouncement(`Approved ${user.name}.`);
      },
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: requestsKey });
        void queryClient.invalidateQueries({ queryKey: usersKey });
      },
    },
  });

  const denyMutation = useDenyAccessRequest({
    mutation: {
      onMutate: async ({ id }) => {
        await queryClient.cancelQueries({ queryKey: requestsKey });
        const previous = queryClient.getQueryData<AdminUser[]>(requestsKey);
        if (previous) {
          queryClient.setQueryData(
            requestsKey,
            previous.filter((user) => user.id !== id),
          );
        }
        return { previous };
      },
      onError: (caught, _variables, context) => {
        if (context?.previous) {
          queryClient.setQueryData(requestsKey, context.previous);
        }
        setError(errorMessage(caught, "The request could not be denied."));
      },
      onSuccess: (user) => {
        setDenyTarget(null);
        setDenyReason("");
        setError(null);
        setAnnouncement(`Denied ${user.name}.`);
      },
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: requestsKey });
        void queryClient.invalidateQueries({ queryKey: usersKey });
      },
    },
  });

  const removeMutation = useRemoveUserAccess({
    mutation: {
      onMutate: async ({ id }) => {
        await queryClient.cancelQueries({ queryKey: usersKey });
        const previous = queryClient.getQueryData<AdminUser[]>(usersKey);
        if (previous) {
          queryClient.setQueryData(
            usersKey,
            previous.filter((user) => user.id !== id),
          );
        }
        return { previous };
      },
      onError: (caught, _variables, context) => {
        if (context?.previous) {
          queryClient.setQueryData(usersKey, context.previous);
        }
        setError(errorMessage(caught, "Access could not be removed."));
      },
      onSuccess: (user) => {
        setError(null);
        setAnnouncement(`Removed access for ${user.name}.`);
      },
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: requestsKey });
        void queryClient.invalidateQueries({ queryKey: usersKey });
      },
    },
  });

  const roleMutation = useUpdateUserRole({
    mutation: {
      onMutate: async ({ id, data }) => {
        await queryClient.cancelQueries({ queryKey: usersKey });
        const previous = queryClient.getQueryData<AdminUser[]>(usersKey);
        if (previous) {
          queryClient.setQueryData(
            usersKey,
            previous.map((user) =>
              user.id === id ? { ...user, role: data.role } : user,
            ),
          );
        }
        return { previous };
      },
      onError: (caught, _variables, context) => {
        if (context?.previous) {
          queryClient.setQueryData(usersKey, context.previous);
        }
        setError(errorMessage(caught, "The role could not be changed."));
      },
      onSuccess: (user) => {
        setError(null);
        setAnnouncement(
          user.role === "admin"
            ? `Made ${user.name} an admin.`
            : `Removed admin role from ${user.name}.`,
        );
      },
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: requestsKey });
        void queryClient.invalidateQueries({ queryKey: usersKey });
      },
    },
  });

  const pendingUsers = requestsQuery.data ?? [];
  const approvedUsers = usersQuery.data ?? [];
  const approvedAdminCount = approvedUsers.filter(
    (user) => user.role === "admin",
  ).length;
  const isBusy =
    approveMutation.isPending ||
    denyMutation.isPending ||
    removeMutation.isPending ||
    roleMutation.isPending;

  const confirmRemoveAccess = (user: AdminUser) => {
    const isLastAdmin = user.role === "admin" && approvedAdminCount <= 1;
    if (isLastAdmin) {
      setError(
        "This is the last admin. Make another approved user an admin before removing this account.",
      );
      return;
    }
    Alert.alert(
      "Remove access?",
      `${user.name} will lose access to company settings and batch history.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove access",
          style: "destructive",
          onPress: () => removeMutation.mutate({ id: user.id }),
        },
      ],
    );
  };

  const changeRole = (user: AdminUser, role: "admin" | "staff") => {
    if (role === "staff" && user.role === "admin" && approvedAdminCount <= 1) {
      setError(
        "This is the last admin. Make another approved user an admin before removing this role.",
      );
      return;
    }
    roleMutation.mutate({ id: user.id, data: { role } });
  };

  const showDenyDialog = (user: AdminUser) => {
    setError(null);
    setDenyReason("");
    setDenyTarget(user);
  };

  const denyRequest = () => {
    if (!denyTarget) return;
    denyMutation.mutate({
      id: denyTarget.id,
      data: { reason: denyReason.trim() || undefined },
    });
  };

  const refreshControlActive =
    requestsQuery.isRefetching || usersQuery.isRefetching;

  return (
    <>
      <Screen
        title="Admin"
        subtitle="Review company access requests and manage approved users."
        refreshing={refreshControlActive}
        onRefresh={() => void refreshLists()}
      >
        {error ? <ErrorBanner message={error} /> : null}
        <AppText accessibilityLiveRegion="polite" style={styles.announcement}>
          {announcement}
        </AppText>
        <View style={styles.tabs} accessibilityRole="tablist">
          <Pressable
            accessibilityLabel={`Requests, ${pendingUsers.length} waiting`}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === "requests" }}
            onFocus={() => setFocusedTab("requests")}
            onBlur={() => setFocusedTab(null)}
            onPress={() => setTab("requests")}
            style={[
              styles.tab,
              {
                backgroundColor:
                  tab === "requests" ? colors.accent : colors.card,
                borderColor:
                  focusedTab === "requests" ? colors.focus : colors.border,
                borderWidth: focusedTab === "requests" ? 2 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.tabText,
                {
                  color:
                    tab === "requests"
                      ? colors.accentForeground
                      : colors.foreground,
                },
              ]}
            >
              Requests ({pendingUsers.length})
            </Text>
          </Pressable>
          <Pressable
            accessibilityLabel={`Users, ${approvedUsers.length} approved`}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === "users" }}
            onFocus={() => setFocusedTab("users")}
            onBlur={() => setFocusedTab(null)}
            onPress={() => setTab("users")}
            style={[
              styles.tab,
              {
                backgroundColor: tab === "users" ? colors.accent : colors.card,
                borderColor:
                  focusedTab === "users" ? colors.focus : colors.border,
                borderWidth: focusedTab === "users" ? 2 : 1,
              },
            ]}
          >
            <Text
              style={[
                styles.tabText,
                {
                  color:
                    tab === "users"
                      ? colors.accentForeground
                      : colors.foreground,
                },
              ]}
            >
              Users ({approvedUsers.length})
            </Text>
          </Pressable>
        </View>

        {tab === "requests" ? (
          requestsQuery.isLoading && pendingUsers.length === 0 ? (
            <Card>
              <AppText accessibilityLiveRegion="polite">
                Loading access requests…
              </AppText>
            </Card>
          ) : pendingUsers.length === 0 ? (
            <Card>
              <AppText style={styles.emptyTitle}>No requests waiting</AppText>
              <AppText secondary>
                New company accounts will appear here when they request access.
              </AppText>
            </Card>
          ) : (
            pendingUsers.map((user) => (
              <Card key={user.id}>
                <AppText style={styles.userName}>{user.name}</AppText>
                <AppText secondary>{user.email}</AppText>
                <AppText secondary>
                  Requested {formatRequestedAt(user.requestedAt)}
                </AppText>
                <View style={styles.actions}>
                  <SecondaryButton
                    label="Approve"
                    accessibilityLabel={`Approve access for ${user.name}`}
                    disabled={isBusy}
                    onPress={() => approveMutation.mutate({ id: user.id })}
                    style={styles.actionButton}
                  />
                  <SecondaryButton
                    label="Deny"
                    accessibilityLabel={`Deny access for ${user.name}`}
                    disabled={isBusy}
                    onPress={() => showDenyDialog(user)}
                    style={styles.actionButton}
                  />
                </View>
              </Card>
            ))
          )
        ) : usersQuery.isLoading && approvedUsers.length === 0 ? (
          <Card>
            <AppText accessibilityLiveRegion="polite">
              Loading approved users…
            </AppText>
          </Card>
        ) : approvedUsers.length === 0 ? (
          <Card>
            <AppText style={styles.emptyTitle}>No approved users</AppText>
            <AppText secondary>
              Approve a request before managing company access.
            </AppText>
          </Card>
        ) : (
          approvedUsers.map((user) => {
            const isLastAdmin =
              user.role === "admin" && approvedAdminCount <= 1;
            return (
              <Card key={user.id}>
                <AppText style={styles.userName}>{user.name}</AppText>
                <AppText secondary>{user.email}</AppText>
                <View
                  style={[
                    styles.roleBadge,
                    {
                      backgroundColor: colors.muted,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <AppText style={styles.roleText}>
                    {user.role === "admin" ? "Admin" : "Staff"}
                  </AppText>
                </View>
                {isLastAdmin ? (
                  <AppText secondary>
                    At least one approved admin must remain. Make another user
                    an admin first.
                  </AppText>
                ) : null}
                <View style={styles.actions}>
                  <SecondaryButton
                    label={
                      user.role === "admin" ? "Remove admin" : "Make admin"
                    }
                    accessibilityLabel={
                      user.role === "admin"
                        ? `Remove admin role from ${user.name}`
                        : `Make ${user.name} an admin`
                    }
                    disabled={isBusy || isLastAdmin}
                    onPress={() =>
                      changeRole(
                        user,
                        user.role === "admin" ? "staff" : "admin",
                      )
                    }
                    style={styles.actionButton}
                  />
                  <SecondaryButton
                    label="Remove access"
                    accessibilityLabel={`Remove company access for ${user.name}`}
                    disabled={isBusy || isLastAdmin}
                    onPress={() => confirmRemoveAccess(user)}
                    style={styles.actionButton}
                  />
                </View>
              </Card>
            );
          })
        )}
        <SecondaryButton
          label="Sign out"
          accessibilityLabel="Sign out of Photo Watermarker"
          onPress={() =>
            Alert.alert(
              "Sign out?",
              "You will need your company Google account to sign in again.",
              [
                { text: "Cancel", style: "cancel" },
                { text: "Sign out", onPress: () => void auth.signOut() },
              ],
            )
          }
        />
      </Screen>

      <Modal
        visible={!!denyTarget}
        transparent
        animationType="none"
        onRequestClose={() => setDenyTarget(null)}
      >
        <View
          style={[
            styles.modalOverlay,
            {
              backgroundColor: colors.overlay,
              paddingTop: insets.top + 16,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <KeyboardAvoidingView behavior="padding" style={styles.modalKeyboard}>
            <ScrollView
              contentContainerStyle={styles.modalScroll}
              keyboardShouldPersistTaps="handled"
            >
              <View
                accessibilityViewIsModal
                style={[
                  styles.modalCard,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                    borderRadius: colors.radius,
                  },
                ]}
              >
                <Text
                  ref={dialogHeading}
                  accessibilityRole="header"
                  style={[styles.dialogTitle, { color: colors.foreground }]}
                >
                  Deny access request?
                </Text>
                {denyTarget ? (
                  <AppText secondary>
                    {denyTarget.name} · {denyTarget.email}
                  </AppText>
                ) : null}
                {error ? <ErrorBanner message={error} /> : null}
                <TextInput
                  accessibilityLabel="Optional reason for denying this request"
                  accessibilityHint="The user will be able to read this reason."
                  accessibilityRole="text"
                  value={denyReason}
                  onChangeText={setDenyReason}
                  onFocus={() => setReasonFocused(true)}
                  onBlur={() => setReasonFocused(false)}
                  placeholder="Optional reason"
                  placeholderTextColor={colors.mutedForeground}
                  maxLength={500}
                  multiline
                  textAlignVertical="top"
                  style={[
                    styles.reasonInput,
                    {
                      color: colors.foreground,
                      backgroundColor: colors.secondary,
                      borderColor: reasonFocused
                        ? colors.focus
                        : colors.controlBorder,
                      borderWidth: reasonFocused ? 2 : 1,
                    },
                  ]}
                />
                <AppText secondary>{denyReason.length}/500</AppText>
                <View style={styles.dialogActions}>
                  <SecondaryButton
                    label="Cancel"
                    accessibilityLabel="Cancel denying this request"
                    disabled={denyMutation.isPending}
                    onPress={() => setDenyTarget(null)}
                    style={styles.actionButton}
                  />
                  <PrimaryButton
                    label={denyMutation.isPending ? "Denying…" : "Deny request"}
                    accessibilityLabel={`Confirm denying access for ${denyTarget?.name ?? "this user"}`}
                    loading={denyMutation.isPending}
                    disabled={denyMutation.isPending}
                    onPress={denyRequest}
                  />
                </View>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  announcement: { minHeight: 0 },
  tabs: { flexDirection: "row", gap: 10 },
  tab: {
    flex: 1,
    minHeight: 52,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  tabText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 15,
    textAlign: "center",
  },
  userName: { fontFamily: "Inter_600SemiBold", fontSize: 18 },
  emptyTitle: { fontFamily: "Inter_600SemiBold", fontSize: 18 },
  actions: { flexDirection: "row", gap: 10 },
  actionButton: { flex: 1, minWidth: 0 },
  roleBadge: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  roleText: { fontFamily: "Inter_600SemiBold" },
  modalOverlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  modalKeyboard: { flex: 1, width: "100%", maxWidth: 520 },
  modalScroll: { flexGrow: 1, justifyContent: "center" },
  modalCard: {
    borderWidth: 1,
    padding: 18,
    gap: 14,
  },
  dialogTitle: { fontFamily: "Inter_700Bold", fontSize: 21 },
  reasonInput: {
    minHeight: 112,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  dialogActions: { flexDirection: "row", gap: 10 },
});
