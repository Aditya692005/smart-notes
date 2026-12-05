import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // bcrypt hash, never the password itself; not loaded unless asked for
    passwordHash: { type: String, required: true, select: false },
    // Only on demo accounts ("Try the demo"): when the account and its notes are deleted
    demoExpiresAt: Date,
  },
  {
    timestamps: true,
    toJSON: {
      transform: (doc, ret) => {
        delete ret.passwordHash;
        return ret;
      },
    },
  },
);

// Finding demo accounts that ran out (only demo accounts are in this index)
userSchema.index({ demoExpiresAt: 1 }, { partialFilterExpression: { demoExpiresAt: { $exists: true } } });

// True if the account exists and, for a demo account, hasn't run out
userSchema.statics.isActive = async function (userId) {
  return Boolean(await this.exists({ _id: userId, demoExpiresAt: { $not: { $lte: new Date() } } }));
};

export const User = mongoose.model("User", userSchema);
