<?php

declare(strict_types=1);

use App\Services\Finance\StatementCsv;
use App\Services\PrivateImage;
use Illuminate\Foundation\Testing\TestCase;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\UploadedFile;
use PHPUnit\Framework\Attributes\DataProvider;

final class FinanceTest extends TestCase
{
    public static function spreadsheetValues(): iterable
    {
        foreach (['=1+2', '  +99', '-11', '@SUM(A1)', "\tword", "\ntext", "\rdata"] as $input) {
            yield [$input];
        }
    }

    #[DataProvider('spreadsheetValues')]
    public function testExportNeutralizesFormulas(string $input): void
    {
        self::assertSame("\"'".$input.'"', StatementCsv::cell($input));
    }

    public function testCsvEscapesEmbeddedQuotes(): void
    {
        self::assertSame('"Tea, ""East"""', StatementCsv::cell('Tea, "East"'));
    }

    public function testPhotoDownscalesWithoutChangingAspectRatio(): void
    {
        $bytes = PrivateImage::jpeg(UploadedFile::fake()->image('counter.png', 3000, 500));
        self::assertSame([2400, 400, IMAGETYPE_JPEG], array_slice(getimagesizefromstring($bytes), 0, 3));
    }

    public function testSmallImageRejected(): void
    {
        $this->expectException(HttpResponseException::class);
        PrivateImage::jpeg(UploadedFile::fake()->image('receipt.jpg', 99, 200));
    }
}
