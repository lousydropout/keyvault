/**
 * Centralized logging utility for the Keyvault browser extension.
 * 
 * - Disables debug/info logs in production builds
 * - Sanitizes sensitive data in all logs
 * - Preserves warn/error logs in production (sanitized) for troubleshooting
 */

const isProd = import.meta.env.PROD;

/**
 * Recursively sanitizes input to redact sensitive fields.
 * 
 * @param input - The value to sanitize
 * @returns Sanitized value with sensitive fields redacted
 */
const sensitive = /^(?:password|username|encrypted|privateKey|passphrase|secret|otp|passkeys|token|pat|authorization|recoveryCode|description|ciphertext|jwk|userHandle|certificate|fingerprint|note|seed|url|linkedSites|formFields|value|values|raw|keyvaultBrowserUnlock|keyvaultScreenUnlock)$/i;

export function sanitize(input: any): any {
  if (typeof input === "string") {
    // Redact whole containers (including arrays of mapped values) before
    // applying the existing string filter to individual fields or fragments.
    let message = input;
    if (/^\s*[\[{]/.test(input)) {
      try { message = JSON.stringify(sanitize(JSON.parse(input))); }
      catch { /* A text fragment may still contain individual JSON fields. */ }
    }
    return message.replace(/"(\w+)"\s*:\s*"(?:[^"\\]|\\.)*"/g, (match, key: string) => {
      if (!sensitive.test(key)) return match;
      const name = key.toLowerCase() === "privatekey" ? "privateKey" : key.toLowerCase();
      return '"' + name + '":"[REDACTED]"';
    });
  }
  
  if (typeof input === "object" && input !== null) {
    const clone: any = Array.isArray(input) ? [] : {};
    
    for (const [key, value] of Object.entries(input)) {
      if (sensitive.test(key)) {
        clone[key] = "[REDACTED]";
      } else {
        clone[key] = sanitize(value);
      }
    }
    
    return clone;
  }
  
  return input;
}

/**
 * Internal print function that handles sanitization and environment-based logging.
 * 
 * @param level - The log level
 * @param args - Arguments to log
 */
function print(level: "debug" | "info" | "warn" | "error", ...args: any[]): void {
  const safe = args.map(sanitize);
  
  // In development, all logs are enabled
  if (!isProd) {
    console[level](...safe);
    return;
  }
  
  // In production, only warn and error are enabled
  if (["warn", "error"].includes(level)) {
    console[level](...safe);
  }
}

/**
 * Logger utility with methods for different log levels.
 * 
 * - debug/info: Disabled in production
 * - warn/error: Enabled in production (sanitized)
 */
export const logger = {
  debug: (...args: any[]) => print("debug", ...args),
  info: (...args: any[]) => print("info", ...args),
  warn: (...args: any[]) => print("warn", ...args),
  error: (...args: any[]) => print("error", ...args),
  
  /**
   * Performance timing wrapper (auto-disabled in production).
   * 
   * @param label - Label for the timer
   */
  time: (label: string) => {
    if (!isProd) {
      console.time(label);
    }
  },
  
  /**
   * End performance timing (auto-disabled in production).
   * 
   * @param label - Label for the timer
   */
  timeEnd: (label: string) => {
    if (!isProd) {
      console.timeEnd(label);
    }
  },
};
