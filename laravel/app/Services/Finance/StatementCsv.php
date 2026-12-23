<?php

declare(strict_types=1);

namespace App\Services\Finance;

use Carbon\CarbonImmutable;

final class StatementCsv
{
    public static function cell(mixed $value): string
    {
        $text = (string) $value;
        if (preg_match('/^\s*[=+@-]|^[\t\r\n]/u', $text)) {
            $text = "'".$text;
        }
        return '"'.str_replace('"', '""', $text).'"';
    }

    private static function money(int $value): string
    {
        return sprintf('%s%d.%02d', $value < 0 ? '-' : '', abs(intdiv($value, 100)), abs($value % 100));
    }

    public static function render(iterable $items, string $role): string
    {
        $admin = $role === 'admin';
        $statement = $role !== 'customer';
        $headers = ['Reference', 'Invoice'];
        if ($admin) {
            array_push($headers, 'Customer', 'Email', 'Phone', 'Phone verified', 'Voucher code');
        }
        array_push($headers, 'Partner', 'Branch', 'Redeemed UTC', 'Face BDT', 'Bill BDT', 'Discount BDT', 'Customer paid BDT', 'Forfeited BDT', 'Receipt', 'Payout', 'Campaign');
        if ($statement) {
            array_push($headers, 'Original payable BDT', 'Paid BDT', 'Adjustment BDT', 'Transfer date (Bangladesh)');
        }
        $line = fn (array $cells) => implode(',', array_map(self::cell(...), $cells))."\r\n";
        $output = "\xef\xbb\xbf".$line($headers);
        foreach ($items as $row) {
            $cells = [$row->reference, $row->invoice_number];
            if ($admin) {
                array_push($cells, $row->customer_name, $row->customer_email, $row->customer_phone, $row->verified_phone ? 'Yes' : 'No', $row->voucher_code);
            }
            array_push($cells, $row->partner_name, $row->outlet_name, CarbonImmutable::parse($row->created_at, 'UTC')->format('Y-m-d\TH:i:s.v\Z'));
            foreach (['face', 'bill', 'discount', 'due', 'forfeited'] as $amount) {
                $cells[] = self::money((int) $row->{$amount.'_poisha'});
            }
            array_push($cells, $row->receipt_status, $row->payout_status, $row->campaign_name);
            if ($statement) {
                array_push(
                    $cells,
                    self::money((int) $row->payable_poisha),
                    self::money((int) $row->paid_poisha),
                    self::money((int) $row->adjustment_poisha),
                    $row->transfer_date
                );
            }
            $output .= $line($cells);
        }
        return $output;
    }
}
