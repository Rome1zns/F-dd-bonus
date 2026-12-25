import { msg } from "gt-next";

export interface LocaleOption {
  value: string;
  label: string;
}

export const CURRENCY_OPTIONS: LocaleOption[] = [
  { value: "KZT", label: msg("KZT - Kazakhstani Tenge") },
  { value: "RUB", label: msg("RUB - Russian Ruble") },
  { value: "USD", label: msg("USD - US Dollar") },
  { value: "EUR", label: msg("EUR - Euro") },
  { value: "GBP", label: msg("GBP - British Pound") },
  { value: "CAD", label: msg("CAD - Canadian Dollar") },
  { value: "AUD", label: msg("AUD - Australian Dollar") },
  { value: "AED", label: msg("AED - UAE Dirham") },
  { value: "SAR", label: msg("SAR - Saudi Riyal") },
  { value: "INR", label: msg("INR - Indian Rupee") },
  { value: "JPY", label: msg("JPY - Japanese Yen") },
  { value: "SGD", label: msg("SGD - Singapore Dollar") },
];

export const TIMEZONE_OPTIONS: LocaleOption[] = [
  { value: "Asia/Almaty", label: msg("Asia/Almaty (UTC+5)") },
  { value: "Asia/Aqtobe", label: msg("Asia/Aqtobe (UTC+5)") },
  { value: "Asia/Qyzylorda", label: msg("Asia/Qyzylorda (UTC+5)") },
  { value: "Europe/Moscow", label: msg("Europe/Moscow (UTC+3)") },
  { value: "UTC", label: "UTC" },
  { value: "America/New_York", label: "America/New_York" },
  { value: "America/Chicago", label: "America/Chicago" },
  { value: "America/Denver", label: "America/Denver" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles" },
  { value: "Europe/London", label: "Europe/London" },
  { value: "Europe/Amsterdam", label: "Europe/Amsterdam" },
  { value: "Europe/Berlin", label: "Europe/Berlin" },
  { value: "Asia/Dubai", label: "Asia/Dubai" },
  { value: "Asia/Kolkata", label: "Asia/Kolkata" },
  { value: "Asia/Singapore", label: "Asia/Singapore" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo" },
  { value: "Australia/Sydney", label: "Australia/Sydney" },
];

export function optionsWithCurrent(
  options: LocaleOption[],
  currentValue: string,
): LocaleOption[] {
  if (!currentValue || options.some((option) => option.value === currentValue)) {
    return options;
  }

  return [{ value: currentValue, label: currentValue }, ...options];
}
