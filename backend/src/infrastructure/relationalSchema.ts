/* Explicit mapping to ordinary PostgreSQL columns; no entity JSON columns. */
export const relationalSchema = {
  "accounts": [
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "name",
      "column": "name",
      "kind": "text",
      "required": true
    },
    {
      "property": "type",
      "column": "type",
      "kind": "text",
      "required": true
    },
    {
      "property": "initialBalance",
      "column": "initial_balance_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "credit_cards": [
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "name",
      "column": "name",
      "kind": "text",
      "required": true
    },
    {
      "property": "brand",
      "column": "brand",
      "kind": "text",
      "required": true
    },
    {
      "property": "lastFourDigits",
      "column": "last_four_digits",
      "kind": "text",
      "required": true
    },
    {
      "property": "limit",
      "column": "limit_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "closingDay",
      "column": "closing_day",
      "kind": "int",
      "required": true
    },
    {
      "property": "dueDay",
      "column": "due_day",
      "kind": "int",
      "required": true
    },
    {
      "property": "color",
      "column": "color",
      "kind": "text",
      "required": true
    },
    {
      "property": "isActive",
      "column": "is_active",
      "kind": "bool",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "piggy_banks": [
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "name",
      "column": "name",
      "kind": "text",
      "required": true
    },
    {
      "property": "description",
      "column": "description",
      "kind": "text",
      "required": true
    },
    {
      "property": "targetAmount",
      "column": "target_amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "initialAmount",
      "column": "initial_amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "monthlyContribution",
      "column": "monthly_contribution_cents",
      "kind": "money",
      "required": false
    },
    {
      "property": "deadline",
      "column": "deadline",
      "kind": "date",
      "required": false
    },
    {
      "property": "icon",
      "column": "icon",
      "kind": "text",
      "required": false
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "groups": [
    {
      "property": "ownerId",
      "column": "owner_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "name",
      "column": "name",
      "kind": "text",
      "required": true
    },
    {
      "property": "description",
      "column": "description",
      "kind": "text",
      "required": true
    },
    {
      "property": "type",
      "column": "type",
      "kind": "text",
      "required": true
    },
    {
      "property": "targetAmount",
      "column": "target_amount_cents",
      "kind": "money",
      "required": false
    },
    {
      "property": "initialFundAmount",
      "column": "initial_fund_amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "eventDate",
      "column": "event_date",
      "kind": "date",
      "required": false
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "transactions": [
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "type",
      "column": "type",
      "kind": "text",
      "required": true
    },
    {
      "property": "nature",
      "column": "nature",
      "kind": "text",
      "required": true
    },
    {
      "property": "financialScope",
      "column": "financial_scope",
      "kind": "text",
      "required": false
    },
    {
      "property": "description",
      "column": "description",
      "kind": "text",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "date",
      "column": "date",
      "kind": "date",
      "required": true
    },
    {
      "property": "categoryId",
      "column": "category_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "accountId",
      "column": "account_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "paymentMethod",
      "column": "payment_method",
      "kind": "text",
      "required": true
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": true
    },
    {
      "property": "recurrenceType",
      "column": "recurrence_type",
      "kind": "text",
      "required": true
    },
    {
      "property": "notes",
      "column": "notes",
      "kind": "text",
      "required": false
    },
    {
      "property": "groupId",
      "column": "group_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "creditCardId",
      "column": "credit_card_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "installmentNumber",
      "column": "installment_number",
      "kind": "int",
      "required": false
    },
    {
      "property": "installmentCount",
      "column": "installment_count",
      "kind": "int",
      "required": false
    },
    {
      "property": "parentTransactionId",
      "column": "parent_transaction_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "sourceAccountId",
      "column": "source_account_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "destinationAccountId",
      "column": "destination_account_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "sourcePiggyBankId",
      "column": "source_piggy_bank_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "destinationPiggyBankId",
      "column": "destination_piggy_bank_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "destinationGroupId",
      "column": "destination_group_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "destinationCreditCardId",
      "column": "destination_credit_card_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "invoiceReference",
      "column": "invoice_reference",
      "kind": "text",
      "required": false
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "budgets": [
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "categoryId",
      "column": "category_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "limitAmount",
      "column": "limit_amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "period",
      "column": "period",
      "kind": "text",
      "required": true
    },
    {
      "property": "referenceMonth",
      "column": "reference_month",
      "kind": "text",
      "required": false
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "invoice_payments": [
    {
      "property": "cardId",
      "column": "card_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "referenceMonth",
      "column": "reference_month",
      "kind": "text",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "accountId",
      "column": "account_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "date",
      "column": "date",
      "kind": "date",
      "required": true
    },
    {
      "property": "transactionId",
      "column": "transaction_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    }
  ],
  "notifications": [
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "type",
      "column": "type",
      "kind": "text",
      "required": true
    },
    {
      "property": "title",
      "column": "title",
      "kind": "text",
      "required": true
    },
    {
      "property": "message",
      "column": "message",
      "kind": "text",
      "required": true
    },
    {
      "property": "read",
      "column": "read",
      "kind": "bool",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "actionUrl",
      "column": "action_url",
      "kind": "text",
      "required": false
    }
  ],
  "friend_requests": [
    {
      "property": "senderId",
      "column": "sender_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "receiverId",
      "column": "receiver_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "friendships": [
    {
      "property": "userA",
      "column": "user_a",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "userB",
      "column": "user_b",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    }
  ],
  "conversations": [
    {
      "property": "type",
      "column": "type",
      "kind": "text",
      "required": true
    },
    {
      "property": "groupId",
      "column": "group_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "updatedAt",
      "column": "updated_at",
      "kind": "time",
      "required": true
    }
  ],
  "conversation_members": [
    {
      "property": "conversationId",
      "column": "conversation_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "joinedAt",
      "column": "joined_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "lastReadAt",
      "column": "last_read_at",
      "kind": "time",
      "required": false
    }
  ],
  "messages": [
    {
      "property": "conversationId",
      "column": "conversation_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "senderId",
      "column": "sender_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "content",
      "column": "content",
      "kind": "text",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    }
  ],
  "audit_logs": [
    {
      "property": "eventType",
      "column": "event_type",
      "kind": "text",
      "required": true
    },
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": false
    },
    {
      "property": "timestamp",
      "column": "timestamp",
      "kind": "time",
      "required": true
    }
  ],
  "audit_attributes": [
    {
      "property": "auditId",
      "column": "audit_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "attribute",
      "column": "attribute",
      "kind": "text",
      "required": true
    },
    {
      "property": "value",
      "column": "value",
      "kind": "text",
      "required": true
    },
    {
      "property": "valueType",
      "column": "value_type",
      "kind": "text",
      "required": true
    }
  ],
  "piggy_movements": [
    {
      "property": "piggyBankId",
      "column": "piggy_bank_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "type",
      "column": "type",
      "kind": "text",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "date",
      "column": "date",
      "kind": "date",
      "required": true
    },
    {
      "property": "description",
      "column": "description",
      "kind": "text",
      "required": false
    },
    {
      "property": "accountId",
      "column": "account_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "transactionId",
      "column": "transaction_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    }
  ],
  "group_members": [
    {
      "property": "groupId",
      "column": "group_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "role",
      "column": "role",
      "kind": "text",
      "required": true
    },
    {
      "property": "expectedContribution",
      "column": "expected_contribution_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "joinedAt",
      "column": "joined_at",
      "kind": "time",
      "required": true
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": true
    }
  ],
  "group_contributions": [
    {
      "property": "groupId",
      "column": "group_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "sourceAccountId",
      "column": "source_account_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "financialTransactionId",
      "column": "financial_transaction_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "date",
      "column": "date",
      "kind": "date",
      "required": true
    },
    {
      "property": "description",
      "column": "description",
      "kind": "text",
      "required": false
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    }
  ],
  "group_expenses": [
    {
      "property": "groupId",
      "column": "group_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "description",
      "column": "description",
      "kind": "text",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "paidByUserId",
      "column": "paid_by_user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "date",
      "column": "date",
      "kind": "date",
      "required": true
    },
    {
      "property": "category",
      "column": "category",
      "kind": "text",
      "required": true
    },
    {
      "property": "splitType",
      "column": "split_type",
      "kind": "text",
      "required": true
    },
    {
      "property": "paymentSource",
      "column": "payment_source",
      "kind": "text",
      "required": true
    },
    {
      "property": "sourceAccountId",
      "column": "source_account_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "financialTransactionId",
      "column": "financial_transaction_id",
      "kind": "text",
      "required": false
    },
    {
      "property": "notes",
      "column": "notes",
      "kind": "text",
      "required": false
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    }
  ],
  "group_expense_splits": [
    {
      "property": "expenseId",
      "column": "expense_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "userId",
      "column": "user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "percentage",
      "column": "percentage",
      "kind": "decimal",
      "required": false
    },
    {
      "property": "shares",
      "column": "shares",
      "kind": "int",
      "required": false
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": true
    }
  ],
  "group_fund_movements": [
    {
      "property": "expenseId",
      "column": "expense_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "type",
      "column": "type",
      "kind": "text",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "date",
      "column": "date",
      "kind": "date",
      "required": true
    },
    {
      "property": "description",
      "column": "description",
      "kind": "text",
      "required": true
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": true
    }
  ],
  "settlements": [
    {
      "property": "groupId",
      "column": "group_id",
      "kind": "text",
      "required": true
    },
    {
      "property": "fromUserId",
      "column": "from_user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "toUserId",
      "column": "to_user_id",
      "kind": "uuid",
      "required": true
    },
    {
      "property": "amount",
      "column": "amount_cents",
      "kind": "money",
      "required": true
    },
    {
      "property": "status",
      "column": "status",
      "kind": "text",
      "required": false
    },
    {
      "property": "createdAt",
      "column": "created_at",
      "kind": "time",
      "required": false
    },
    {
      "property": "settledAt",
      "column": "settled_at",
      "kind": "time",
      "required": false
    }
  ],
  "user_preferences": [
    {
      "property": "hidden",
      "column": "hidden",
      "kind": "bool",
      "required": true
    },
    {
      "property": "compact",
      "column": "compact",
      "kind": "bool",
      "required": true
    }
  ]
} as const;
