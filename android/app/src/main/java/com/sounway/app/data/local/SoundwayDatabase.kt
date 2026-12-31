package com.sounway.app.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        LikedTrackEntity::class,
        PlaylistEntity::class,
        PlaylistTrackEntity::class,
        PlayHistoryEntity::class,
        PlayedKeyEntity::class,
        LyricsCacheEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class SoundwayDatabase : RoomDatabase() {
    abstract fun likedTrackDao(): LikedTrackDao
    abstract fun playlistDao(): PlaylistDao
    abstract fun historyDao(): HistoryDao
    abstract fun playedKeyDao(): PlayedKeyDao
    abstract fun lyricsCacheDao(): LyricsCacheDao

    companion object {
        fun build(context: Context): SoundwayDatabase =
            Room.databaseBuilder(
                context.applicationContext,
                SoundwayDatabase::class.java,
                "soundway.db",
            )
                .fallbackToDestructiveMigration(dropAllTables = true)
                .build()
    }
}
