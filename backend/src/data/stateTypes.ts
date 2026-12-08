import type { Account, AuditLog, Budget, Conversation, ConversationMember, CreditCard, CreditCardInvoicePayment, FriendRequest, Friendship, Group, Message, PasswordResetToken, PiggyBank, Profile, Session, Transaction, User } from "../core/types.js";

/** Transient unit of work. All durable state is read from / committed to Supabase. */
export interface DatabaseState {
  transactions: Transaction[]; accounts: Account[]; piggyBanks: PiggyBank[]; groups: Group[];
  budgets: Budget[]; creditCards: CreditCard[]; invoicePayments: CreditCardInvoicePayment[];
  notifications: { id: string; userId: string; type: string; title: string; message: string; read: boolean; createdAt: string; actionUrl?: string }[];
  profiles: Profile[]; friendRequests: FriendRequest[]; friendships: Friendship[];
  conversations: Conversation[]; conversationMembers: ConversationMember[]; messages: Message[];
  users: User[]; sessions: Session[]; passwordResetTokens: PasswordResetToken[]; auditLogs: AuditLog[];
  preferences: { id: string; hidden: boolean; compact: boolean }[];
}
