import java.io.File

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

android {
    namespace = "com.sounway.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sounway.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 500
        versionName = "5.0.0"

        resourceConfigurations += setOf("id", "en")

        vectorDrawables {
            useSupportLibrary = true
        }
    }

    signingConfigs {
        create("release") {
            val ksPath = project.findProperty("SOUNDWAY_KEYSTORE_PATH")?.toString()
                ?: System.getenv("SOUNDWAY_KEYSTORE_PATH")
            if (!ksPath.isNullOrBlank()) {
                val ksFile = File(ksPath)
                if (ksFile.exists()) {
                    storeFile = ksFile
                    storePassword = project.findProperty("SOUNDWAY_KEYSTORE_PASSWORD")?.toString()
                        ?: System.getenv("SOUNDWAY_KEYSTORE_PASSWORD")
                        ?: ""
                    keyAlias = project.findProperty("SOUNDWAY_KEY_ALIAS")?.toString()
                        ?: System.getenv("SOUNDWAY_KEY_ALIAS")
                        ?: "soundway"
                    keyPassword = project.findProperty("SOUNDWAY_KEY_PASSWORD")?.toString()
                        ?: System.getenv("SOUNDWAY_KEY_PASSWORD")
                        ?: ""
                }
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
        }
        release {
            val releaseConfig = signingConfigs.getByName("release")
            val hasSigning = releaseConfig.storeFile?.exists() == true
            signingConfig = if (hasSigning) releaseConfig else signingConfigs.getByName("debug")
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        resources {
            excludes += setOf(
                "/META-INF/{AL2.0,LGPL2.1}",
                "/META-INF/LICENSE*",
                "/META-INF/NOTICE*",
                "DebugProbesKt.bin",
            )
        }
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.navigation.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.animation)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.media3.exoplayer)
    implementation(libs.androidx.media3.session)
    implementation(libs.androidx.media3.datasource)
    implementation(libs.androidx.media3.datasource.okhttp)
    implementation(libs.androidx.media3.database)
    implementation(libs.androidx.media3.common)

    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

    implementation(libs.androidx.datastore.preferences)

    implementation(libs.okhttp)
    implementation(libs.coil.compose)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.serialization.json)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
