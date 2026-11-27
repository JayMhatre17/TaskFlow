"use client";

import { Controller, useFormContext } from "react-hook-form";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type SelectOption = {
  label: string;
  value: string;
  disabled?: boolean;
};

type SelectRHFProps = {
  name: string;
  label?: string;
  placeholder?: string;
  options: SelectOption[];
  disabled?: boolean;
};

const SelectRHF = ({
  name,
  label,
  placeholder = "Select an option",
  options,
  disabled = false,
}: SelectRHFProps) => {
  const { control } = useFormContext();

  return (
    <div>
      {label && (
        <label className="mb-2 block text-sm font-medium">{label}</label>
      )}

      <Controller
        name={name}
        control={control}
        render={({ field, fieldState }) => {
          const selectedOption = options.find(
            (option) => option.value === field.value,
          );

          return (
            <>
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={disabled}
              >
                <SelectTrigger disabled={disabled}>
                  <SelectValue placeholder={placeholder}>
                    {selectedOption?.label}
                  </SelectValue>
                </SelectTrigger>

                <SelectContent alignItemWithTrigger={false}>
                  {options.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      disabled={option.disabled}
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {fieldState.error && (
                <p className="mt-1 text-sm text-destructive">
                  {fieldState.error.message}
                </p>
              )}
            </>
          );
        }}
      />
    </div>
  );
};

export default SelectRHF;
