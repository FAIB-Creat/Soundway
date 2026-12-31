package com.sounway.app.data.local

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "liked_tracks")
data class LikedTrackEntity(
    @PrimaryKey val canonicalKey: String,
    val trackJson: String,
    val likedAtMs: Long,
)

@Entity(tableName = "playlists")
data class PlaylistEntity(
    @PrimaryKey val id: String,
    val name: String,
    val createdAtMs: Long,
    val updatedAtMs: Long,
)

@Entity(
    tableName = "playlist_tracks",
    primaryKeys = ["playlistId", "canonicalKey"],
)
data class PlaylistTrackEntity(
    val playlistId: String,
    val canonicalKey: String,
    val trackJson: String,
    val addedAtMs: Long,
    val position: Int,
)

@Entity(tableName = "play_history")
data class PlayHistoryEntity(
    @PrimaryKey val canonicalKey: String,
    val trackJson: String,
    val playedAtMs: Long,
    val playCount: Int = 1,
)

@Entity(tableName = "played_keys")
data class PlayedKeyEntity(
    @PrimaryKey val canonicalKey: String,
    val artistKey: String,
    val playedAtMs: Long,
)

@Entity(tableName = "lyrics_cache")
data class LyricsCacheEntity(
    @PrimaryKey val trackKey: String,
    val lyricsJson: String,
    val lastAccessedMs: Long,
)
