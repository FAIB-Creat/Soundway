package com.sounway.app.playback

import android.media.audiofx.BassBoost
import android.media.audiofx.DynamicsProcessing
import android.media.audiofx.Equalizer
import android.os.Build

class AudioEffectsController {

    private var currentSessionId: Int = 0
    private var bassBoost: BassBoost? = null
    private var equalizer: Equalizer? = null
    private var dynamicsProcessing: DynamicsProcessing? = null

    private var bassBoostEnabled: Boolean = false
    private var nightComfortEnabled: Boolean = false

    fun bindAudioSession(audioSessionId: Int) {
        if (audioSessionId <= 0 || audioSessionId == currentSessionId) return
        release()
        currentSessionId = audioSessionId
        applyBassBoost(bassBoostEnabled)
        applyNightComfort(nightComfortEnabled)
    }

    fun setBassBoost(enabled: Boolean) {
        bassBoostEnabled = enabled
        applyBassBoost(enabled)
    }

    fun setNightComfort(enabled: Boolean) {
        nightComfortEnabled = enabled
        applyNightComfort(enabled)
    }

    private fun applyBassBoost(enabled: Boolean) {
        if (currentSessionId <= 0) return
        try {
            if (bassBoost == null && enabled) {
                bassBoost = BassBoost(0, currentSessionId)
            }
            bassBoost?.let { fx ->
                if (fx.strengthSupported) {
                    fx.setStrength(if (enabled) 420 else 0)
                }
                fx.enabled = enabled
            }
        } catch (_: Throwable) {
            runCatching { bassBoost?.release() }
            bassBoost = null
        }
    }

    private fun applyNightComfort(enabled: Boolean) {
        if (currentSessionId <= 0) return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                if (dynamicsProcessing == null && enabled) {
                    val config = DynamicsProcessing.Config.Builder(
                        DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
                        1,
                        true,
                        3,
                        false,
                        0,
                        false,
                        0,
                        true,
                    ).build()
                    dynamicsProcessing = DynamicsProcessing(0, currentSessionId, config).apply {
                        val limiter = DynamicsProcessing.Limiter(
                            true,
                            true,
                            0,
                            3f,
                            60f,
                            4f,
                            -4f,
                            0f,
                        )
                        setLimiterAllChannelsTo(limiter)
                        val eq = getPreEqByChannelIndex(0)
                        if (eq.bandCount >= 3) {
                            eq.getBand(0).gain = -2.5f
                            eq.getBand(1).gain = 1.0f
                            eq.getBand(2).gain = -2.0f
                        }
                        setPreEqAllChannelsTo(eq)
                    }
                }
                dynamicsProcessing?.enabled = enabled
            } else {
                if (equalizer == null && enabled) {
                    equalizer = Equalizer(0, currentSessionId)
                }
                equalizer?.let { eq ->
                    val bands = eq.numberOfBands.toInt()
                    val minMb = eq.bandLevelRange[0]
                    for (i in 0 until bands) {
                        val target = when {
                            i == 0 -> (minMb / 4).toShort()
                            i == bands - 1 -> (minMb / 4).toShort()
                            else -> 0.toShort()
                        }
                        eq.setBandLevel(i.toShort(), if (enabled) target else 0.toShort())
                    }
                    eq.enabled = enabled
                }
            }
        } catch (_: Throwable) {
            runCatching { dynamicsProcessing?.release() }
            runCatching { equalizer?.release() }
            dynamicsProcessing = null
            equalizer = null
        }
    }

    fun release() {
        runCatching { bassBoost?.release() }
        runCatching { equalizer?.release() }
        runCatching { dynamicsProcessing?.release() }
        bassBoost = null
        equalizer = null
        dynamicsProcessing = null
        currentSessionId = 0
    }
}
