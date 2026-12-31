package com.sounway.app.core

enum class ErrorCode(val label: String) {
    TIMEOUT_PREPARE("TIMEOUT_PREPARE"),
    HTTP_403("HTTP_403"),
    IO_ERROR("IO_ERROR"),
    FORMAT_UNSUPPORTED("FORMAT_UNSUPPORTED"),
    NO_MATCH("NO_MATCH"),
    OFFLINE("OFFLINE"),
    NETWORK_TIMEOUT("NETWORK_TIMEOUT"),
    UNKNOWN("ERROR"),
}

data class SoundwayError(
    val code: ErrorCode,
    val message: String,
    val recoverable: Boolean = true,
) {
    companion object {
        fun fromCode(code: ErrorCode, detail: String? = null): SoundwayError {
            val defaultMsg = when (code) {
                ErrorCode.TIMEOUT_PREPARE -> "Koneksi audio terlalu lambat"
                ErrorCode.HTTP_403 -> "Sumber audio menolak akses"
                ErrorCode.IO_ERROR -> "Gagal memuat aliran audio"
                ErrorCode.FORMAT_UNSUPPORTED -> "Format audio tidak didukung"
                ErrorCode.NO_MATCH -> "Audio penuh yang cocok belum ditemukan"
                ErrorCode.OFFLINE -> "Perangkat sedang offline"
                ErrorCode.NETWORK_TIMEOUT -> "Batas waktu jaringan habis"
                ErrorCode.UNKNOWN -> "Terjadi kendala pemutaran"
            }
            return SoundwayError(
                code = code,
                message = detail?.takeIf { it.isNotBlank() } ?: defaultMsg,
                recoverable = true,
            )
        }
    }
}
